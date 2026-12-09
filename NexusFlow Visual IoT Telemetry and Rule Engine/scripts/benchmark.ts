import dotenv from 'dotenv';
import { runIngestionBenchmark } from '../server/services/benchmarkService.ts';

dotenv.config();

interface BenchCliOptions {
  apiUrl: string;
  totalReadings: number;
  concurrency: number;
  mode: 'pipeline' | 'api_db' | 'http';
}

function parseArgs(): BenchCliOptions {
  const args = process.argv.slice(2);
  const map = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token.startsWith('--')) {
      const [key, inlineVal] = token.slice(2).split('=');
      if (inlineVal !== undefined) {
        map.set(key, inlineVal);
      } else if (args[i + 1] && !args[i + 1].startsWith('--')) {
        map.set(key, args[i + 1]);
        i += 1;
      }
    }
  }

  return {
    apiUrl: (map.get('url') ?? process.env.NEXUSFLOW_API_URL ?? 'http://localhost:3000').replace(
      /\/$/,
      ''
    ),
    totalReadings: Math.max(10, Number(map.get('count') ?? 500) || 500),
    concurrency: Math.max(1, Number(map.get('concurrency') ?? 25) || 25),
    mode: (map.get('mode') ?? 'pipeline') as BenchCliOptions['mode'],
  };
}

async function runHttpBenchmark(opts: BenchCliOptions): Promise<void> {
  const latencies: number[] = [];
  let successful = 0;
  let failed = 0;
  let nextIdx = 0;
  const startedAt = performance.now();

  async function worker(): Promise<void> {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= opts.totalReadings) return;

      const t0 = performance.now();
      try {
        const res = await fetch(`${opts.apiUrl}/api/telemetry`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deviceId: `bench-http-${(idx % 5) + 1}`,
            sensorType: 'temperature',
            value: 25 + (idx % 15),
            unit: '°C',
            timestamp: new Date().toISOString(),
            source: 'benchmark',
            isGenerated: true,
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          successful += 1;
        } else {
          failed += 1;
        }
      } catch {
        failed += 1;
      }
      latencies.push(performance.now() - t0);
    }
  }

  await Promise.all(Array.from({ length: opts.concurrency }, () => worker()));
  const durationMs = Math.max(0.01, performance.now() - startedAt);
  latencies.sort((a, b) => a - b);
  const avg = latencies.reduce((a, b) => a + b, 0) / Math.max(1, latencies.length);
  const p95 = latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * 0.95) - 1)] ?? 0;

  console.log(
    JSON.stringify(
      {
        mode: 'http',
        apiUrl: opts.apiUrl,
        totalReadings: opts.totalReadings,
        concurrency: opts.concurrency,
        successfulReadings: successful,
        failedReadings: failed,
        durationMs: Math.round(durationMs * 100) / 100,
        throughputPerSec: Math.round((opts.totalReadings / (durationMs / 1000)) * 100) / 100,
        latencyMs: {
          min: Math.round((latencies[0] ?? 0) * 1000) / 1000,
          avg: Math.round(avg * 1000) / 1000,
          p95: Math.round(p95 * 1000) / 1000,
          max: Math.round((latencies[latencies.length - 1] ?? 0) * 1000) / 1000,
        },
      },
      null,
      2
    )
  );
}

async function main(): Promise<void> {
  const opts = parseArgs();
  console.log(
    `[Benchmark] Running mode=${opts.mode}, readings=${opts.totalReadings}, concurrency=${opts.concurrency}`
  );

  if (opts.mode === 'http') {
    await runHttpBenchmark(opts);
    return;
  }

  const report = await runIngestionBenchmark({
    mode: opts.mode,
    totalReadings: opts.totalReadings,
    concurrency: opts.concurrency,
  });
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error('[Benchmark] Failed:', err);
  process.exit(1);
});
