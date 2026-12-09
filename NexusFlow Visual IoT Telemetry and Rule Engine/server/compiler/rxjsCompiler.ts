import type { Observable, Subscription } from 'rxjs';
import { EMPTY, catchError, merge, share, tap } from 'rxjs';
import type {
  NodeTraceSnapshot,
  PipelineAlertRecord,
  PipelineGraph,
  SerializedNode,
  StreamPacket,
  SupportedNodeType,
  TelemetryReading,
} from '../../shared/types.ts';
import { validatePipelineGraph } from './graphValidator.ts';
import { getExecutableNodeSpec } from './nodeRegistry.ts';

export interface CompiledPipelineHandlers {
  onNodePacket?: (trace: NodeTraceSnapshot) => void;
  onTerminalPacket?: (nodeId: string, packet: StreamPacket) => void;
  onAlert?: (alert: PipelineAlertRecord) => void;
  onError?: (nodeId: string, error: Error) => void;
}

export interface CompiledPipeline {
  pipelineId: string;
  pipelineName: string;
  graph: PipelineGraph;
  compiledAt: string;
  topologicalOrder: string[];
  nodeStreams: Map<string, Observable<StreamPacket>>;
  start: (
    telemetry$: Observable<TelemetryReading>,
    handlers?: CompiledPipelineHandlers
  ) => { subscriptionCount: number };
  stop: () => void;
  isRunning: () => boolean;
}

export class PipelineCompilationError extends Error {
  validationErrors: ReturnType<typeof validatePipelineGraph>['errors'];

  constructor(
    message: string,
    validationErrors: ReturnType<typeof validatePipelineGraph>['errors']
  ) {
    super(message);
    this.name = 'PipelineCompilationError';
    this.validationErrors = validationErrors;
  }
}

export function compilePipelineGraph(graph: PipelineGraph): CompiledPipeline {
  const validation = validatePipelineGraph(graph);
  if (!validation.valid) {
    const firstMsg = validation.errors[0]?.message ?? 'Invalid pipeline graph.';
    throw new PipelineCompilationError(
      `Pipeline compilation failed: ${firstMsg}`,
      validation.errors
    );
  }

  const nodeMap = new Map<string, SerializedNode>();
  for (const node of graph.nodes) {
    nodeMap.set(node.id, node);
  }

  const incomingEdges = new Map<string, string[]>();
  const outgoingCount = new Map<string, number>();
  for (const node of graph.nodes) {
    incomingEdges.set(node.id, []);
    outgoingCount.set(node.id, 0);
  }
  for (const edge of graph.edges) {
    incomingEdges.get(edge.target)?.push(edge.source);
    outgoingCount.set(edge.source, (outgoingCount.get(edge.source) ?? 0) + 1);
  }

  const compiledAt = new Date().toISOString();
  let subscriptions: Subscription[] = [];
  let running = false;
  let activeStreams = new Map<string, Observable<StreamPacket>>();

  function stop(): void {
    for (const sub of subscriptions) {
      sub.unsubscribe();
    }
    subscriptions = [];
    running = false;
  }

  function start(
    telemetry$: Observable<TelemetryReading>,
    handlers: CompiledPipelineHandlers = {}
  ): { subscriptionCount: number } {
    if (running) {
      stop();
    }

    const nodeStreams = new Map<string, Observable<StreamPacket>>();
    const traceCounts = new Map<string, number>();

    const pipelineId = graph.id || 'pipeline-default';
    const pipelineName = graph.name || 'Untitled Pipeline';

    const ctx = {
      pipelineId,
      pipelineName,
      emitAlert: (alert: PipelineAlertRecord) => {
        handlers.onAlert?.(alert);
      },
      emitError: (nodeId: string, err: Error) => {
        handlers.onError?.(nodeId, err);
      },
    };

    for (const nodeId of validation.topologicalOrder) {
      const node = nodeMap.get(nodeId)!;
      const spec = getExecutableNodeSpec(node.type);
      if (!spec) {
        throw new PipelineCompilationError(
          `Unsupported node type "${node.type}" during compilation.`,
          [
            {
              code: 'UNSUPPORTED_NODE_TYPE',
              severity: 'error',
              nodeId: node.id,
              message: `Unsupported node type "${node.type}".`,
            },
          ]
        );
      }

      const config = (node.data?.config ?? {}) as Record<string, unknown>;
      let stream$: Observable<StreamPacket>;

      if (spec.buildSourceStream) {
        stream$ = spec.buildSourceStream(telemetry$, config, { pipelineId, pipelineName });
      } else {
        const parentIds = incomingEdges.get(nodeId) ?? [];
        const parentStreams = parentIds
          .map((pid) => nodeStreams.get(pid))
          .filter((s): s is Observable<StreamPacket> => Boolean(s));

        if (parentStreams.length === 0) {
          throw new PipelineCompilationError(
            `Node "${nodeId}" has no compiled upstream streams.`,
            [
              {
                code: 'MISSING_UPSTREAM_STREAM',
                severity: 'error',
                nodeId,
                message: `Node "${nodeId}" has no upstream stream.`,
              },
            ]
          );
        }

        const upstream$ =
          parentStreams.length === 1 ? parentStreams[0] : merge(...parentStreams);

        if (spec.buildTransformStream) {
          stream$ = spec.buildTransformStream(upstream$, config);
        } else if (spec.buildSinkStream) {
          stream$ = spec.buildSinkStream(nodeId, upstream$, config, ctx);
        } else {
          stream$ = upstream$;
        }
      }

      const instrumented$ = stream$.pipe(
        tap((packet) => {
          const nextCount = (traceCounts.get(nodeId) ?? 0) + 1;
          traceCounts.set(nodeId, nextCount);
          handlers.onNodePacket?.({
            pipelineId,
            nodeId,
            nodeType: node.type as SupportedNodeType,
            processedCount: nextCount,
            lastUpdatedAt: new Date().toISOString(),
            lastPacket: packet,
          });
        }),
        catchError((err) => {
          const errorObj = err instanceof Error ? err : new Error(String(err));
          handlers.onError?.(nodeId, errorObj);
          return EMPTY;
        }),
        share()
      );

      nodeStreams.set(nodeId, instrumented$);
    }

    activeStreams = nodeStreams;

    // Subscribe to all leaf/terminal nodes (nodes with 0 outgoing edges)
    // This triggers execution along every branch of the DAG cleanly without duplicate fan-out subscriptions.
    const terminalNodeIds = validation.topologicalOrder.filter(
      (id) => (outgoingCount.get(id) ?? 0) === 0
    );

    for (const terminalId of terminalNodeIds) {
      const terminalStream$ = nodeStreams.get(terminalId);
      if (terminalStream$) {
        const sub = terminalStream$.subscribe({
          next: (packet) => {
            handlers.onTerminalPacket?.(terminalId, packet);
          },
          error: (err) => {
            const errorObj = err instanceof Error ? err : new Error(String(err));
            handlers.onError?.(terminalId, errorObj);
          },
        });
        subscriptions.push(sub);
      }
    }

    running = true;
    return { subscriptionCount: subscriptions.length };
  }

  return {
    pipelineId: graph.id || 'pipeline-default',
    pipelineName: graph.name || 'Untitled Pipeline',
    graph,
    compiledAt,
    topologicalOrder: validation.topologicalOrder,
    nodeStreams: activeStreams,
    start,
    stop,
    isRunning: () => running,
  };
}
