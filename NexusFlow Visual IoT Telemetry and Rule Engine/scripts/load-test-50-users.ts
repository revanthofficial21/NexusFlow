import http from 'node:http';
import { createApiApp } from '../server/app.ts';
import { pipelineManager } from '../server/services/pipelineManager.ts';
import { createDefaultPipelineGraph } from '../shared/nodeRegistry.ts';

async function main(): Promise<void> {
  const CONCURRENT_USERS = Number(process.argv[2] ?? 50) || 50;
  const REQUESTS_PER_USER = Number(process.argv[3] ?? 10) || 10;

  const app = createApiApp();
  const server = http.createServer(app);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr !== 'object') {
    throw new Error('Failed to bind temporary load-test server.');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const graph = createDefaultPipelineGraph();
  await fetch(`${baseUrl}/api/pipelines/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ graph }),
  });

  const latencies: number[] = [];
  let succeeded = 0;
  let failed = 0;
  const tStart = performance.now();

  await Promise.all(
    Array.from({ length: CONCURRENT_USERS }, async (_, userIdx) => {
      for (let i = 0; i < REQUESTS_PER_USER; i++) {
        const reqStart = performance.now();
        try {
          const postRes = await fetch(`${baseUrl}/api/telemetry`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              deviceId: `load-dev-${userIdx}`,
              sensorType: 'temperature',
              value: 24 + ((userIdx + i) % 70),
              source: 'generated',
            }),
          });
          const alertsRes = await fetch(`${baseUrl}/api/alerts?limit=10`);
          if (postRes.status === 201 && alertsRes.status === 200) {
            succeeded += 1;
          } else {
            failed += 1;
          }
        } catch {
          failed += 1;
        }
        latencies.push(performance.now() - reqStart);
      }
    })
  );

  const durationMs = performance.now() - tStart;
  latencies.sort((a, b) => a - b);
  const avg = latencies.reduce((a, b) => a + b, 0) / Math.max(1, latencies.length);
  const p95 =
    latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * 0.95) - 1)] ?? 0;
  const totalOperations = CONCURRENT_USERS * REQUESTS_PER_USER;

  console.log(
    JSON.stringify(
      {
        concurrentUsers: CONCURRENT_USERS,
        requestsPerUser: REQUESTS_PER_USER,
        totalOperations,
        succeeded,
        failed,
        durationMs: Math.round(durationMs * 100) / 100,
        throughputOpsPerSec: Math.round((totalOperations / (durationMs / 1000)) * 100) / 100,
        latencyMs: {
          min: Math.round((latencies[0] ?? 0) * 100) / 100,
          avg: Math.round(avg * 100) / 100,
          p95: Math.round(p95 * 100) / 100,
          max: Math.round((latencies[latencies.length - 1] ?? 0) * 100) / 100,
        },
      },
      null,
      2
    )
  );

  pipelineManager.stopAll();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

main().catch((err) => {
  console.error('[LoadTest] Failed:', err);
  process.exit(1);
});
