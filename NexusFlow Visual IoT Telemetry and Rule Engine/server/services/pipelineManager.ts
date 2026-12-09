import type { Server as SocketIOServer } from 'socket.io';
import { createDefaultPipelineGraph } from '../../shared/nodeRegistry.ts';
import type {
  ExecutionLogEntry,
  GraphValidationResult,
  ManagedPipelineSummary,
  NodeTraceSnapshot,
  PipelineAlertRecord,
  PipelineExecutionStatus,
  PipelineGraph,
  StreamPacket,
} from '../../shared/types.ts';
import { validatePipelineGraph } from '../compiler/graphValidator.ts';
import {
  type CompiledPipeline,
  PipelineCompilationError,
  compilePipelineGraph,
} from '../compiler/rxjsCompiler.ts';
import { getDatabaseStatus } from '../config/database.ts';
import { getExecutionLogModel, getPipelineModel } from '../models/PersistenceModels.ts';
import { alertService } from './alertService.ts';
import { telemetryBus$ } from './telemetryService.ts';

const MAX_RESULTS = 150;
const MAX_LOGS = 400;

interface ManagedPipelineEntry {
  id: string;
  graph: PipelineGraph;
  compiled: CompiledPipeline | null;
  status: PipelineExecutionStatus;
  createdAt: string;
  updatedAt: string;
}

function makeInitialStatus(pipelineId: string, pipelineName: string): PipelineExecutionStatus {
  return {
    pipelineId,
    pipelineName,
    state: 'draft',
    compiledAt: null,
    startedAt: null,
    stoppedAt: null,
    totalPacketsProcessed: 0,
    totalAlertsTriggered: 0,
    activeSubscriptionCount: 0,
    topologicalOrder: [],
    lastError: null,
    nodeTraces: {},
  };
}

class PipelineManager {
  private io: SocketIOServer | null = null;
  private pipelines = new Map<string, ManagedPipelineEntry>();
  private activePipelineId: string;
  private recentResults: Array<{
    pipelineId: string;
    nodeId: string;
    packet: StreamPacket;
    recordedAt: string;
  }> = [];
  private executionLogs: ExecutionLogEntry[] = [];

  constructor() {
    const def = createDefaultPipelineGraph();
    const defaultId = def.id || 'pipeline-default-temp-guard';
    def.id = defaultId;
    const now = new Date().toISOString();
    this.pipelines.set(defaultId, {
      id: defaultId,
      graph: def,
      compiled: null,
      status: makeInitialStatus(defaultId, def.name),
      createdAt: now,
      updatedAt: now,
    });
    this.activePipelineId = defaultId;
  }

  attachSocketServer(io: SocketIOServer): void {
    this.io = io;
  }

  private addLog(entry: Omit<ExecutionLogEntry, 'id' | 'timestamp'>): ExecutionLogEntry {
    const full: ExecutionLogEntry = {
      ...entry,
      id: `LOG-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      timestamp: new Date().toISOString(),
    };
    this.executionLogs.unshift(full);
    if (this.executionLogs.length > MAX_LOGS) {
      this.executionLogs.length = MAX_LOGS;
    }
    this.io?.emit('pipeline:log', full);

    if (getDatabaseStatus().state === 'connected') {
      const LogModel = getExecutionLogModel();
      void LogModel.create({
        logId: full.id,
        pipelineId: full.pipelineId,
        pipelineName: full.pipelineName,
        nodeId: full.nodeId,
        event: full.event,
        level: full.level,
        message: full.message,
        details: full.details,
        timestamp: new Date(full.timestamp),
      }).catch(() => {
        // Non-blocking
      });
    }

    return full;
  }

  private persistPipelineMetadata(entry: ManagedPipelineEntry): void {
    if (getDatabaseStatus().state !== 'connected') return;
    const PipelineModel = getPipelineModel();
    void PipelineModel.updateOne(
      { pipelineId: entry.id },
      {
        $set: {
          pipelineId: entry.id,
          name: entry.graph.name,
          description: entry.graph.description ?? '',
          graph: entry.graph,
          state: entry.status.state,
          updatedAt: new Date(entry.updatedAt),
        },
        $setOnInsert: {
          createdAt: new Date(entry.createdAt),
        },
      },
      { upsert: true }
    ).catch(() => {
      // Non-blocking
    });
  }

  private broadcastStatus(entry: ManagedPipelineEntry): void {
    const snapshot: PipelineExecutionStatus = {
      ...entry.status,
      nodeTraces: { ...entry.status.nodeTraces },
    };
    if (entry.id === this.activePipelineId) {
      this.io?.emit('pipeline:status', snapshot);
    }
    this.io?.emit('pipelines:updated', this.listPipelines());
  }

  private getOrCreateEntry(id?: string, graph?: PipelineGraph): ManagedPipelineEntry {
    const resolvedId = id || graph?.id || this.activePipelineId;
    const existing = this.pipelines.get(resolvedId);
    if (existing) {
      return existing;
    }

    const now = new Date().toISOString();
    const baseGraph = graph
      ? { ...structuredClone(graph), id: resolvedId }
      : { ...createDefaultPipelineGraph(), id: resolvedId };
    const created: ManagedPipelineEntry = {
      id: resolvedId,
      graph: baseGraph,
      compiled: null,
      status: makeInitialStatus(resolvedId, baseGraph.name || 'Untitled Pipeline'),
      createdAt: now,
      updatedAt: now,
    };
    this.pipelines.set(resolvedId, created);
    return created;
  }

  listPipelines(): ManagedPipelineSummary[] {
    return Array.from(this.pipelines.values()).map((entry) => ({
      id: entry.id,
      name: entry.graph.name,
      description: entry.graph.description,
      graph: structuredClone(entry.graph),
      status: {
        ...entry.status,
        nodeTraces: { ...entry.status.nodeTraces },
      },
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
    }));
  }

  getPipeline(id: string): ManagedPipelineSummary | null {
    const entry = this.pipelines.get(id);
    if (!entry) return null;
    return {
      id: entry.id,
      name: entry.graph.name,
      description: entry.graph.description,
      graph: structuredClone(entry.graph),
      status: {
        ...entry.status,
        nodeTraces: { ...entry.status.nodeTraces },
      },
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
    };
  }

  createPipeline(graph: PipelineGraph): {
    ok: boolean;
    pipeline?: ManagedPipelineSummary;
    validation: GraphValidationResult;
  } {
    const id =
      graph.id?.trim() ||
      `pipe-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const normalizedGraph: PipelineGraph = {
      ...structuredClone(graph),
      id,
      version: graph.version || '1.0.0',
      name: graph.name?.trim() || 'Untitled Pipeline',
    };

    const validation = validatePipelineGraph(normalizedGraph);
    const now = new Date().toISOString();
    const entry: ManagedPipelineEntry = {
      id,
      graph: normalizedGraph,
      compiled: null,
      status: {
        ...makeInitialStatus(id, normalizedGraph.name),
        state: validation.valid ? 'validated' : 'draft',
        topologicalOrder: validation.topologicalOrder,
        lastError: validation.valid ? null : validation.errors[0]?.message ?? null,
      },
      createdAt: now,
      updatedAt: now,
    };

    this.pipelines.set(id, entry);
    this.activePipelineId = id;
    this.persistPipelineMetadata(entry);

    this.addLog({
      pipelineId: id,
      pipelineName: normalizedGraph.name,
      event: 'created',
      level: 'info',
      message: `Pipeline "${normalizedGraph.name}" created (${normalizedGraph.nodes.length} nodes, ${normalizedGraph.edges.length} edges).`,
    });

    this.broadcastStatus(entry);
    return { ok: true, pipeline: this.getPipeline(id)!, validation };
  }

  updatePipeline(
    id: string,
    graph: PipelineGraph
  ): {
    ok: boolean;
    pipeline?: ManagedPipelineSummary;
    validation?: GraphValidationResult;
    error?: string;
  } {
    const existing = this.pipelines.get(id);
    if (!existing) {
      return { ok: false, error: `Pipeline "${id}" not found.` };
    }

    const wasRunning = existing.compiled?.isRunning() ?? false;
    if (wasRunning) {
      existing.compiled?.stop();
    }

    const normalizedGraph: PipelineGraph = {
      ...structuredClone(graph),
      id,
      version: graph.version || '1.0.0',
      name: graph.name?.trim() || existing.graph.name || 'Untitled Pipeline',
    };

    const validation = validatePipelineGraph(normalizedGraph);
    existing.graph = normalizedGraph;
    existing.updatedAt = new Date().toISOString();
    existing.status = {
      ...existing.status,
      pipelineId: id,
      pipelineName: normalizedGraph.name,
      state: validation.valid ? 'validated' : 'draft',
      topologicalOrder: validation.topologicalOrder,
      activeSubscriptionCount: 0,
      lastError: validation.valid ? null : validation.errors[0]?.message ?? null,
    };

    this.activePipelineId = id;
    this.persistPipelineMetadata(existing);
    this.addLog({
      pipelineId: id,
      pipelineName: normalizedGraph.name,
      event: 'updated',
      level: 'info',
      message: `Pipeline "${normalizedGraph.name}" updated.`,
    });

    this.broadcastStatus(existing);
    return { ok: true, pipeline: this.getPipeline(id)!, validation };
  }

  deletePipeline(id: string): { ok: boolean; error?: string } {
    const existing = this.pipelines.get(id);
    if (!existing) {
      return { ok: false, error: `Pipeline "${id}" not found.` };
    }

    if (existing.compiled?.isRunning()) {
      existing.compiled.stop();
    }

    const name = existing.graph.name;
    this.pipelines.delete(id);

    if (this.pipelines.size === 0) {
      const def = createDefaultPipelineGraph();
      const defaultId = def.id || 'pipeline-default-temp-guard';
      def.id = defaultId;
      const now = new Date().toISOString();
      this.pipelines.set(defaultId, {
        id: defaultId,
        graph: def,
        compiled: null,
        status: makeInitialStatus(defaultId, def.name),
        createdAt: now,
        updatedAt: now,
      });
      this.activePipelineId = defaultId;
    } else if (this.activePipelineId === id) {
      this.activePipelineId = Array.from(this.pipelines.keys())[0];
    }

    if (getDatabaseStatus().state === 'connected') {
      const PipelineModel = getPipelineModel();
      void PipelineModel.deleteOne({ pipelineId: id }).catch(() => {});
    }

    this.addLog({
      pipelineId: id,
      pipelineName: name,
      event: 'stopped',
      level: 'warn',
      message: `Pipeline "${name}" deleted.`,
    });

    this.io?.emit('pipelines:updated', this.listPipelines());
    return { ok: true };
  }

  selectActivePipeline(id: string): ManagedPipelineSummary | null {
    const entry = this.pipelines.get(id);
    if (!entry) return null;
    this.activePipelineId = id;
    this.broadcastStatus(entry);
    return this.getPipeline(id);
  }

  getStatus(pipelineId?: string): PipelineExecutionStatus {
    const targetId = pipelineId || this.activePipelineId;
    const entry = this.pipelines.get(targetId);
    if (!entry) {
      return makeInitialStatus(targetId, 'Untitled Pipeline');
    }
    return {
      ...entry.status,
      nodeTraces: { ...entry.status.nodeTraces },
    };
  }

  getAggregateStats(): {
    totalPipelines: number;
    activePipelines: number;
    totalPacketsProcessed: number;
  } {
    let activePipelines = 0;
    let totalPacketsProcessed = 0;
    for (const entry of this.pipelines.values()) {
      if (entry.status.state === 'running') {
        activePipelines += 1;
      }
      totalPacketsProcessed += entry.status.totalPacketsProcessed;
    }
    return {
      totalPipelines: this.pipelines.size,
      activePipelines,
      totalPacketsProcessed,
    };
  }

  getCurrentGraph(pipelineId?: string): PipelineGraph {
    const entry = this.pipelines.get(pipelineId || this.activePipelineId);
    if (!entry) return createDefaultPipelineGraph();
    return structuredClone(entry.graph);
  }

  getResults(
    limit = 50,
    pipelineId?: string
  ): Array<{ pipelineId: string; nodeId: string; packet: StreamPacket; recordedAt: string }> {
    const filtered = pipelineId
      ? this.recentResults.filter((r) => r.pipelineId === pipelineId)
      : this.recentResults;
    return filtered.slice(0, Math.max(1, Math.min(limit, MAX_RESULTS)));
  }

  getAlerts(limit = 50, pipelineId?: string): PipelineAlertRecord[] {
    return alertService.getAlerts({ limit, pipelineId });
  }

  getLogs(filters: { pipelineId?: string; level?: string; limit?: number } = {}): ExecutionLogEntry[] {
    const limit = Math.max(1, Math.min(filters.limit ?? 100, MAX_LOGS));
    return this.executionLogs
      .filter((log) => {
        if (filters.pipelineId && log.pipelineId !== filters.pipelineId) return false;
        if (filters.level && log.level !== filters.level) return false;
        return true;
      })
      .slice(0, limit);
  }

  validate(graph: unknown, pipelineId?: string): GraphValidationResult {
    const result = validatePipelineGraph(graph);
    const targetId = pipelineId || (graph as Partial<PipelineGraph>)?.id || this.activePipelineId;
    const entry = this.getOrCreateEntry(
      targetId,
      typeof graph === 'object' && graph ? (graph as PipelineGraph) : undefined
    );

    if (result.valid) {
      entry.graph = { ...structuredClone(graph as PipelineGraph), id: entry.id };
      entry.updatedAt = new Date().toISOString();
      if (entry.status.state !== 'running') {
        entry.status = {
          ...entry.status,
          pipelineId: entry.id,
          pipelineName: entry.graph.name || 'Untitled Pipeline',
          state: 'validated',
          topologicalOrder: result.topologicalOrder,
          lastError: null,
        };
        this.broadcastStatus(entry);
      }
      this.addLog({
        pipelineId: entry.id,
        pipelineName: entry.graph.name || 'Untitled Pipeline',
        event: 'validated',
        level: 'info',
        message: `Graph validated (${result.topologicalOrder.length} nodes).`,
      });
    } else {
      this.addLog({
        pipelineId: entry.id,
        pipelineName: entry.graph.name || 'Untitled Pipeline',
        event: 'validation_failed',
        level: 'error',
        message: result.errors[0]?.message ?? 'Graph validation failed.',
      });
    }

    return result;
  }

  compile(
    graph: PipelineGraph,
    pipelineId?: string
  ): {
    ok: boolean;
    compiled?: CompiledPipeline;
    validation: GraphValidationResult;
  } {
    const targetId = pipelineId || graph.id || this.activePipelineId;
    const entry = this.getOrCreateEntry(targetId, graph);
    const normalizedGraph = { ...structuredClone(graph), id: entry.id };
    const validation = validatePipelineGraph(normalizedGraph);

    if (!validation.valid) {
      const errMsg = validation.errors[0]?.message ?? 'Validation failed.';
      entry.status = {
        ...entry.status,
        pipelineId: entry.id,
        pipelineName: normalizedGraph.name || 'Untitled Pipeline',
        state: 'failed',
        lastError: errMsg,
      };
      this.addLog({
        pipelineId: entry.id,
        pipelineName: entry.status.pipelineName,
        event: 'validation_failed',
        level: 'error',
        message: errMsg,
      });
      this.broadcastStatus(entry);
      return { ok: false, validation };
    }

    const compiled = compilePipelineGraph(normalizedGraph);
    entry.graph = normalizedGraph;
    entry.compiled = compiled;
    entry.updatedAt = new Date().toISOString();
    entry.status = {
      ...entry.status,
      pipelineId: entry.id,
      pipelineName: compiled.pipelineName,
      state: 'validated',
      compiledAt: compiled.compiledAt,
      topologicalOrder: compiled.topologicalOrder,
      lastError: null,
    };

    this.addLog({
      pipelineId: entry.id,
      pipelineName: compiled.pipelineName,
      event: 'compiled',
      level: 'info',
      message: `Compiled RxJS DAG (${compiled.topologicalOrder.join(' -> ')}).`,
    });
    this.broadcastStatus(entry);
    return { ok: true, compiled, validation };
  }

  start(
    graph?: PipelineGraph,
    pipelineId?: string
  ): {
    ok: boolean;
    status: PipelineExecutionStatus;
    validation?: GraphValidationResult;
    error?: string;
  } {
    const targetId = pipelineId || graph?.id || this.activePipelineId;
    const entry = this.getOrCreateEntry(targetId, graph);
    const targetGraph: PipelineGraph = {
      ...structuredClone(graph ?? entry.graph),
      id: entry.id,
    };

    this.activePipelineId = entry.id;

    if (entry.compiled?.isRunning()) {
      entry.compiled.stop();
    }

    try {
      const compiled = compilePipelineGraph(targetGraph);
      entry.graph = targetGraph;
      entry.compiled = compiled;
      entry.updatedAt = new Date().toISOString();

      entry.status = {
        pipelineId: entry.id,
        pipelineName: compiled.pipelineName,
        state: 'running',
        compiledAt: compiled.compiledAt,
        startedAt: new Date().toISOString(),
        stoppedAt: null,
        totalPacketsProcessed: 0,
        totalAlertsTriggered: 0,
        activeSubscriptionCount: 0,
        topologicalOrder: compiled.topologicalOrder,
        lastError: null,
        nodeTraces: {},
      };

      const { subscriptionCount } = compiled.start(telemetryBus$, {
        onNodePacket: (trace: NodeTraceSnapshot) => {
          entry.status.nodeTraces[trace.nodeId] = trace;
          this.io?.emit('pipeline:trace', trace);
        },
        onTerminalPacket: (nodeId: string, packet: StreamPacket) => {
          entry.status.totalPacketsProcessed += 1;
          const record = {
            pipelineId: entry.id,
            nodeId,
            packet,
            recordedAt: new Date().toISOString(),
          };
          this.recentResults.unshift(record);
          if (this.recentResults.length > MAX_RESULTS) {
            this.recentResults.length = MAX_RESULTS;
          }
          this.io?.emit('pipeline:result', record);
          this.broadcastStatus(entry);
        },
        onAlert: (alert: PipelineAlertRecord) => {
          entry.status.totalAlertsTriggered += 1;
          const recorded = alertService.recordAlert(alert);
          this.addLog({
            pipelineId: entry.id,
            pipelineName: entry.graph.name,
            nodeId: alert.nodeId,
            event: 'alert_triggered',
            level: 'warn',
            message: `${recorded.alertType}: ${recorded.message}`,
            details: { alertId: recorded.id, value: recorded.value, deviceId: recorded.deviceId },
          });
          this.broadcastStatus(entry);
        },
        onError: (nodeId: string, err: Error) => {
          const msg = `Node "${nodeId}" runtime error: ${err.message}`;
          entry.status.lastError = msg;
          alertService.recordPipelineFailureAlert({
            pipelineId: entry.id,
            pipelineName: entry.graph.name,
            nodeId,
            message: msg,
          });
          this.addLog({
            pipelineId: entry.id,
            pipelineName: entry.graph.name,
            nodeId,
            event: 'error',
            level: 'error',
            message: msg,
          });
          this.io?.emit('pipeline:error', {
            pipelineId: entry.id,
            nodeId,
            message: msg,
            at: new Date().toISOString(),
          });
          this.broadcastStatus(entry);
        },
      });

      entry.status.activeSubscriptionCount = subscriptionCount;
      this.persistPipelineMetadata(entry);
      this.addLog({
        pipelineId: entry.id,
        pipelineName: compiled.pipelineName,
        event: 'started',
        level: 'info',
        message: `Started pipeline "${compiled.pipelineName}" with ${subscriptionCount} active RxJS stream branch(es).`,
      });
      this.broadcastStatus(entry);
      return { ok: true, status: this.getStatus(entry.id) };
    } catch (err) {
      const validationErrors =
        err instanceof PipelineCompilationError ? err.validationErrors : [];
      const message = err instanceof Error ? err.message : String(err);

      entry.status = {
        ...entry.status,
        pipelineId: entry.id,
        pipelineName: targetGraph?.name || 'Untitled Pipeline',
        state: 'failed',
        activeSubscriptionCount: 0,
        lastError: message,
      };

      alertService.recordPipelineFailureAlert({
        pipelineId: entry.id,
        pipelineName: entry.status.pipelineName,
        message,
      });

      this.addLog({
        pipelineId: entry.id,
        pipelineName: entry.status.pipelineName,
        event: 'error',
        level: 'error',
        message,
      });
      this.broadcastStatus(entry);

      return {
        ok: false,
        status: this.getStatus(entry.id),
        validation:
          validationErrors.length > 0
            ? {
                valid: false,
                errors: validationErrors,
                warnings: [],
                topologicalOrder: [],
                sourceNodeIds: [],
                sinkNodeIds: [],
              }
            : undefined,
        error: message,
      };
    }
  }

  stop(pipelineId?: string): PipelineExecutionStatus {
    const targetId = pipelineId || this.activePipelineId;
    const entry = this.pipelines.get(targetId);
    if (!entry) {
      return makeInitialStatus(targetId, 'Untitled Pipeline');
    }

    if (entry.compiled) {
      entry.compiled.stop();
    }
    entry.status = {
      ...entry.status,
      state: 'stopped',
      stoppedAt: new Date().toISOString(),
      activeSubscriptionCount: 0,
    };

    this.addLog({
      pipelineId: entry.id,
      pipelineName: entry.graph.name,
      event: 'stopped',
      level: 'info',
      message: `Stopped pipeline "${entry.graph.name}" and disposed RxJS subscriptions.`,
    });
    this.broadcastStatus(entry);
    return this.getStatus(entry.id);
  }

  stopAll(): void {
    for (const entry of this.pipelines.values()) {
      if (entry.compiled?.isRunning()) {
        entry.compiled.stop();
        entry.status = {
          ...entry.status,
          state: 'stopped',
          stoppedAt: new Date().toISOString(),
          activeSubscriptionCount: 0,
        };
      }
    }
  }

  resetToDraft(graph: PipelineGraph, pipelineId?: string): PipelineExecutionStatus {
    const targetId = pipelineId || graph.id || this.activePipelineId;
    const entry = this.getOrCreateEntry(targetId, graph);

    if (entry.compiled?.isRunning()) {
      entry.compiled.stop();
    }
    entry.compiled = null;
    entry.graph = { ...structuredClone(graph), id: entry.id };
    entry.updatedAt = new Date().toISOString();
    this.recentResults = this.recentResults.filter((r) => r.pipelineId !== entry.id);

    entry.status = makeInitialStatus(entry.id, graph.name || 'Untitled Pipeline');
    this.broadcastStatus(entry);
    return this.getStatus(entry.id);
  }
}

export const pipelineManager = new PipelineManager();
