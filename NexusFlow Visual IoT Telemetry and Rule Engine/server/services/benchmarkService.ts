import { Subject } from 'rxjs';
import { createDefaultPipelineGraph } from '../../shared/nodeRegistry.ts';
import type {
  BenchmarkConfig,
  BenchmarkReport,
  TelemetryReading,
} from '../../shared/types.ts';
import { compilePipelineGraph } from '../compiler/rxjsCompiler.ts';
import { getDatabaseStatus } from '../config/database.ts';
import { validateTelemetryPayload } from '../middleware/validation.ts';
import { ingestTelemetryReading } from './telemetryService.ts';

let lastReport: BenchmarkReport | null = null;

export function getLastBenchmarkReport(): BenchmarkReport | null {
  return lastReport;
}

function computePercentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return Math.round(sorted[idx] * 1000) / 1000;
}

export async function runIngestionBenchmark(
  rawConfig: Partial<BenchmarkConfig> = {}
): Promise<BenchmarkReport> {
  const totalReadings = Math.max(
    10,
    Math.min(Math.floor(Number(rawConfig.totalReadings ?? 500)), 10000)
  );
  const concurrency = Math.max(
    1,
    Math.min(Math.floor(Number(rawConfig.concurrency ?? 25)), 200)
  );
  const mode: 'pipeline' | 'api_db' =
    rawConfig.mode === 'api_db' ? 'api_db' : 'pipeline';
  const deviceIdPrefix = (rawConfig.deviceIdPrefix ?? 'bench-sensor').trim() || 'bench-sensor';
  const sensorType = rawConfig.sensorType ?? 'temperature';

  const startedAt = new Date().toISOString();
  const dbConnectedDuringRun = getDatabaseStatus().state === 'connected';
  const latencies: number[] = [];
  let successfulReadings = 0;
  let failedReadings = 0;

  let isolatedBus$: Subject<TelemetryReading> | null = null;
  let stopCompiled: (() => void) | null = null;

  if (mode === 'pipeline') {
    const graph = createDefaultPipelineGraph();
    const sensorNode = graph.nodes.find((n) => n.type === 'sensor');
    if (sensorNode) {
      sensorNode.data.config = {
        ...sensorNode.data.config,
        deviceId: '*',
        sensorType,
        sourceFilter: 'all',
      };
    }
    const compiled = compilePipelineGraph(graph);
    isolatedBus$ = new Subject<TelemetryReading>();
    compiled.start(isolatedBus$);
    stopCompiled = () => compiled.stop();
  }

  const runStart = performance.now();
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (true) {
      const idx = nextIndex;
      nextIndex += 1;
      if (idx >= totalReadings) {
        return;
      }

      const payload = {
        deviceId: `${deviceIdPrefix}-${(idx % 5) + 1}`,
        sensorType,
        value: Math.round((24 + Math.sin(idx * 0.2) * 8) * 100) / 100,
        unit: '°C',
        timestamp: new Date().toISOString(),
        source: 'benchmark',
        isGenerated: true,
      };

      const itemStart = performance.now();
      if (mode === 'pipeline' && isolatedBus$) {
        const validation = validateTelemetryPayload(payload);
        if (validation.valid && validation.reading) {
          isolatedBus$.next(validation.reading);
          successfulReadings += 1;
        } else {
          failedReadings += 1;
        }
      } else {
        const outcome = await ingestTelemetryReading(payload, {
          forwardToPipeline: true,
          skipBroadcast: true,
          skipAnomalyCheck: true,
        });
        if (outcome.ok) {
          successfulReadings += 1;
        } else {
          failedReadings += 1;
        }
      }
      const itemDuration = performance.now() - itemStart;
      latencies.push(itemDuration);
    }
  }

  try {
    const workers = Array.from({ length: concurrency }, () => worker());
    await Promise.all(workers);
  } finally {
    stopCompiled?.();
  }

  const durationMs = Math.max(0.01, performance.now() - runStart);
  const completedAt = new Date().toISOString();

  latencies.sort((a, b) => a - b);
  const sumLatency = latencies.reduce((acc, v) => acc + v, 0);
  const avgLatency = latencies.length > 0 ? sumLatency / latencies.length : 0;

  const throughputPerSec =
    Math.round((totalReadings / (durationMs / 1000)) * 100) / 100;

  const notes =
    mode === 'pipeline'
      ? 'Measured validation + RxJS 4-node DAG compilation & stream execution throughput in memory.'
      : dbConnectedDuringRun
      ? 'Measured full validation + MongoDB Time-Series write + RxJS stream dispatch.'
      : 'MongoDB Not Configured: measured full validation + In-Memory Fallback storage + RxJS stream dispatch.';

  const report: BenchmarkReport = {
    id: `bench-${Date.now()}`,
    mode,
    startedAt,
    completedAt,
    totalReadings,
    concurrency,
    successfulReadings,
    failedReadings,
    durationMs: Math.round(durationMs * 100) / 100,
    throughputPerSec,
    latencyMs: {
      min: Math.round((latencies[0] ?? 0) * 1000) / 1000,
      avg: Math.round(avgLatency * 1000) / 1000,
      p50: computePercentile(latencies, 50),
      p95: computePercentile(latencies, 95),
      max: Math.round((latencies[latencies.length - 1] ?? 0) * 1000) / 1000,
    },
    dbConnectedDuringRun,
    notes,
  };

  lastReport = report;
  return report;
}
