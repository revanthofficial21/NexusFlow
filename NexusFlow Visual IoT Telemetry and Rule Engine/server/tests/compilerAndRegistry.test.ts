import { Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';
import {
  NODE_DEFINITIONS_LIST,
  NODE_REGISTRY,
  createDefaultPipelineGraph,
} from '../../shared/nodeRegistry.ts';
import type {
  PipelineAlertRecord,
  PipelineGraph,
  StreamPacket,
  TelemetryReading,
} from '../../shared/types.ts';
import {
  deserializePipelineGraph,
  serializePipelineGraph,
} from '../../src/services/graphSerializer.ts';
import { validatePipelineGraph } from '../compiler/graphValidator.ts';
import { SERVER_NODE_REGISTRY } from '../compiler/nodeRegistry.ts';
import {
  PipelineCompilationError,
  compilePipelineGraph,
} from '../compiler/rxjsCompiler.ts';

function makeReading(
  value: number,
  deviceId = 'sensor-temp-01',
  isGenerated = true
): TelemetryReading {
  return {
    deviceId,
    sensorType: 'temperature',
    value,
    unit: '°C',
    timestamp: new Date().toISOString(),
    source: isGenerated ? 'generated' : 'physical',
    isGenerated,
  };
}

describe('Centralized Node Registry', () => {
  it('registers all 6 required and preserved node types across shared and server registries', () => {
    const expectedTypes = [
      'sensor',
      'movingAverage',
      'average',
      'threshold',
      'smsAlert',
      'webhook',
    ];
    expect(NODE_DEFINITIONS_LIST.map((d) => d.type).sort()).toEqual(
      [...expectedTypes].sort()
    );
    for (const type of expectedTypes) {
      expect(NODE_REGISTRY[type as keyof typeof NODE_REGISTRY]).toBeDefined();
      expect(SERVER_NODE_REGISTRY[type as keyof typeof SERVER_NODE_REGISTRY]).toBeDefined();
    }
  });
});

describe('Graph JSON Validator', () => {
  it('validates the default 4-node pipeline and computes topological order', () => {
    const graph = createDefaultPipelineGraph();
    const res = validatePipelineGraph(graph);
    expect(res.valid).toBe(true);
    expect(res.errors).toHaveLength(0);
    expect(res.topologicalOrder).toEqual([
      'node-sensor-1',
      'node-ma-1',
      'node-threshold-1',
      'node-sms-1',
    ]);
  });

  it('rejects unsupported node types, invalid configs, and missing nodes', () => {
    const graph = createDefaultPipelineGraph();
    graph.nodes.push({
      id: 'bad-node',
      type: 'unknownTransform',
      position: { x: 0, y: 0 },
      data: { config: {} },
    });
    graph.edges.push({
      id: 'bad-edge',
      source: 'node-sensor-1',
      target: 'missing-node',
      sourceHandle: 'out',
      targetHandle: 'in',
    });
    const ma = graph.nodes.find((n) => n.id === 'node-ma-1')!;
    ma.data.config = { windowSize: 0 };

    const res = validatePipelineGraph(graph);
    expect(res.valid).toBe(false);
    const codes = res.errors.map((e) => e.code);
    expect(codes).toContain('UNSUPPORTED_NODE_TYPE');
    expect(codes).toContain('MISSING_EDGE_TARGET');
    expect(codes).toContain('CONFIG_BELOW_MIN');
  });

  it('rejects incompatible port connections (e.g., threshold -> movingAverage)', () => {
    const graph: PipelineGraph = {
      version: '1.0.0',
      name: 'Invalid Port Flow',
      nodes: [
        {
          id: 's1',
          type: 'sensor',
          position: { x: 0, y: 0 },
          data: { config: { ...NODE_REGISTRY.sensor.defaultConfig } },
        },
        {
          id: 't1',
          type: 'threshold',
          position: { x: 200, y: 0 },
          data: { config: { ...NODE_REGISTRY.threshold.defaultConfig } },
        },
        {
          id: 'ma1',
          type: 'movingAverage',
          position: { x: 400, y: 0 },
          data: { config: { ...NODE_REGISTRY.movingAverage.defaultConfig } },
        },
      ],
      edges: [
        {
          id: 'e1',
          source: 's1',
          target: 't1',
          sourceHandle: 'out',
          targetHandle: 'in',
        },
        {
          id: 'e2',
          source: 't1',
          target: 'ma1',
          sourceHandle: 'out',
          targetHandle: 'in',
        },
      ],
    };

    const res = validatePipelineGraph(graph);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === 'INCOMPATIBLE_CONNECTION')).toBe(true);
  });

  it('detects cyclic dependencies and reports cycle details', () => {
    const graph: PipelineGraph = {
      version: '1.0.0',
      name: 'Cyclic Graph',
      nodes: [
        {
          id: 's1',
          type: 'sensor',
          position: { x: 0, y: 0 },
          data: { config: { ...NODE_REGISTRY.sensor.defaultConfig } },
        },
        {
          id: 'ma1',
          type: 'movingAverage',
          position: { x: 200, y: 0 },
          data: { config: { windowSize: 3 } },
        },
        {
          id: 'ma2',
          type: 'movingAverage',
          position: { x: 400, y: 0 },
          data: { config: { windowSize: 3 } },
        },
      ],
      edges: [
        { id: 'e1', source: 's1', target: 'ma1', sourceHandle: 'out', targetHandle: 'in' },
        { id: 'e2', source: 'ma1', target: 'ma2', sourceHandle: 'out', targetHandle: 'in' },
        { id: 'e3', source: 'ma2', target: 'ma1', sourceHandle: 'out', targetHandle: 'in' },
      ],
    };

    const res = validatePipelineGraph(graph);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === 'CYCLIC_DEPENDENCY')).toBe(true);
  });
});

describe('RxJS Stream Compiler & Dynamic Execution', () => {
  it('compiles and executes Sensor -> Moving Average -> Threshold -> SMS Alert dynamically', () => {
    const graph = createDefaultPipelineGraph();
    const ma = graph.nodes.find((n) => n.id === 'node-ma-1')!;
    ma.data.config = { windowSize: 3 };
    const th = graph.nodes.find((n) => n.id === 'node-threshold-1')!;
    th.data.config = { operator: 'gt', value: 25, label: 'Overheat' };

    const compiled = compilePipelineGraph(graph);
    const bus$ = new Subject<TelemetryReading>();
    const terminalPackets: StreamPacket[] = [];
    const alerts: PipelineAlertRecord[] = [];

    const { subscriptionCount } = compiled.start(bus$, {
      onTerminalPacket: (_nodeId, packet) => terminalPackets.push(packet),
      onAlert: (alert) => alerts.push(alert),
    });

    expect(subscriptionCount).toBe(1);

    // 20 -> avg 20 (OK)
    // 30 -> avg 25 (OK, boundary)
    // 40 -> avg 30 (BREACH > 25)
    bus$.next(makeReading(20));
    bus$.next(makeReading(30));
    bus$.next(makeReading(40));

    expect(terminalPackets.map((p) => p.value)).toEqual([20, 25, 30]);
    expect(terminalPackets.map((p) => p.breached)).toEqual([false, false, true]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].sinkType).toBe('smsAlert');
    expect(alerts[0].deliveryMode).toBe('simulated');
    expect(alerts[0].alertType).toBe('threshold_exceeded');
    expect(alerts[0].status).toBe('active');
    expect(alerts[0].actualValue).toBe(30);
    expect(alerts[0].threshold).toBe(25);

    // Unsubscribe cleanly and confirm no memory leak / post-stop execution
    compiled.stop();
    bus$.next(makeReading(100));
    expect(terminalPackets).toHaveLength(3);
    expect(alerts).toHaveLength(1);
  });

  it('executes Temperature Sensor -> Moving Average -> Threshold (80C) -> SMS Alert end-to-end', () => {
    const graph = createDefaultPipelineGraph();
    const ma = graph.nodes.find((n) => n.id === 'node-ma-1')!;
    ma.data.config = { windowSize: 3, warmupMode: 'partial' };
    const th = graph.nodes.find((n) => n.id === 'node-threshold-1')!;
    th.data.config = { operator: 'gt', value: 80, label: 'Overheat 80C', severity: 'critical' };

    const compiled = compilePipelineGraph(graph);
    const bus$ = new Subject<TelemetryReading>();
    const alerts: PipelineAlertRecord[] = [];
    compiled.start(bus$, {
      onAlert: (alert) => alerts.push(alert),
    });

    bus$.next(makeReading(75));
    bus$.next(makeReading(79));
    bus$.next(makeReading(82)); // avg = 78.67 (OK)
    expect(alerts).toHaveLength(0);

    bus$.next(makeReading(85)); // window [79, 82, 85], avg = 82 > 80 -> BREACH!
    expect(alerts).toHaveLength(1);
    expect(alerts[0].alertType).toBe('threshold_exceeded');
    expect(alerts[0].severity).toBe('critical');
    expect(alerts[0].actualValue).toBe(82);
    expect(alerts[0].threshold).toBe(80);
    compiled.stop();
  });

  it('compiles alternative topologies (fan-out from Moving Average to two Thresholds)', () => {
    const graph: PipelineGraph = {
      version: '1.0.0',
      name: 'Dual Band Guard',
      nodes: [
        {
          id: 's1',
          type: 'sensor',
          position: { x: 0, y: 0 },
          data: {
            config: {
              deviceId: '*',
              sensorType: 'temperature',
              unit: '°C',
              sourceFilter: 'all',
            },
          },
        },
        {
          id: 'ma1',
          type: 'movingAverage',
          position: { x: 220, y: 0 },
          data: { config: { windowSize: 2 } },
        },
        {
          id: 'th-high',
          type: 'threshold',
          position: { x: 450, y: -80 },
          data: { config: { operator: 'gt', value: 30, label: 'High' } },
        },
        {
          id: 'th-low',
          type: 'threshold',
          position: { x: 450, y: 80 },
          data: { config: { operator: 'lt', value: 15, label: 'Low' } },
        },
      ],
      edges: [
        { id: 'e1', source: 's1', target: 'ma1', sourceHandle: 'out', targetHandle: 'in' },
        { id: 'e2', source: 'ma1', target: 'th-high', sourceHandle: 'out', targetHandle: 'in' },
        { id: 'e3', source: 'ma1', target: 'th-low', sourceHandle: 'out', targetHandle: 'in' },
      ],
    };

    const compiled = compilePipelineGraph(graph);
    const bus$ = new Subject<TelemetryReading>();
    const resultsByNode = new Map<string, StreamPacket[]>();

    compiled.start(bus$, {
      onTerminalPacket: (nodeId, packet) => {
        const list = resultsByNode.get(nodeId) ?? [];
        list.push(packet);
        resultsByNode.set(nodeId, list);
      },
    });

    bus$.next(makeReading(10, 'other-device'));
    bus$.next(makeReading(12, 'other-device'));

    const lowResults = resultsByNode.get('th-low') ?? [];
    const highResults = resultsByNode.get('th-high') ?? [];
    expect(lowResults.map((r) => r.value)).toEqual([10, 11]);
    expect(lowResults.map((r) => r.breached)).toEqual([true, true]);
    expect(highResults.map((r) => r.breached)).toEqual([false, false]);

    compiled.stop();
  });

  it('throws PipelineCompilationError on invalid graph', () => {
    expect(() =>
      compilePipelineGraph({ version: '1.0.0', name: 'Empty', nodes: [], edges: [] })
    ).toThrow(PipelineCompilationError);
  });
});

describe('Graph Serialization & Restoration', () => {
  it('round-trips nodes, positions, configs, and edges without loss', () => {
    const def = createDefaultPipelineGraph();
    const deserializedInitial = deserializePipelineGraph(JSON.stringify(def));
    expect(deserializedInitial.ok).toBe(true);

    const reserialized = serializePipelineGraph(
      def.name,
      deserializedInitial.nodes!,
      deserializedInitial.edges!
    );
    const restored = deserializePipelineGraph(JSON.stringify(reserialized));

    expect(restored.ok).toBe(true);
    expect(restored.graph?.nodes).toHaveLength(4);
    expect(restored.graph?.edges).toHaveLength(3);
    expect(restored.graph?.nodes[1].data.config).toEqual(def.nodes[1].data.config);
    expect(restored.graph?.edges[0]).toEqual(def.edges[0]);
  });

  it('handles malformed JSON gracefully', () => {
    const bad = deserializePipelineGraph('{not-valid-json');
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/Invalid JSON/i);
  });
});
