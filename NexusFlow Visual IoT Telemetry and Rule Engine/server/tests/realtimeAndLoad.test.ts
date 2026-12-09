import http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { io as ioClient } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDefaultPipelineGraph } from '../../shared/nodeRegistry.ts';
import { createApiApp } from '../app.ts';
import { alertService } from '../services/alertService.ts';
import { deviceService } from '../services/deviceService.ts';
import { pipelineManager } from '../services/pipelineManager.ts';
import { attachTelemetrySocketServer } from '../services/telemetryService.ts';

describe('Real-Time Socket.IO Broadcasts & 50-Concurrent-User Load Test', () => {
  let httpServer: http.Server;
  let io: SocketIOServer;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createApiApp();
    httpServer = http.createServer(app);
    io = new SocketIOServer(httpServer, {
      cors: { origin: true, methods: ['GET', 'POST', 'PATCH'] },
    });

    pipelineManager.attachSocketServer(io);
    alertService.attachSocketServer(io);
    deviceService.attachSocketServer(io);
    attachTelemetrySocketServer(io);

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    pipelineManager.stopAll();
    io.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  });

  it('broadcasts live telemetry, pipeline output, and alerts over Socket.IO without polling', async () => {
    const socket = ioClient(baseUrl, { transports: ['websocket'] });

    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', (err) => reject(err));
    });

    const graph = createDefaultPipelineGraph();
    graph.nodes.find((n) => n.id === 'node-ma-1')!.data.config = { windowSize: 1 };
    graph.nodes.find((n) => n.id === 'node-threshold-1')!.data.config = {
      operator: 'gt',
      value: 80,
      label: 'Socket Alert Guard',
    };

    const startRes = await fetch(`${baseUrl}/api/pipelines/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ graph }),
    });
    expect(startRes.status).toBe(200);

    const receivedAlert = new Promise<{ deviceId: string; value: number }>((resolve) => {
      socket.once('pipeline:alert', (alert) => resolve(alert));
    });
    const receivedTelemetry = new Promise<{ reading: { value: number } }>((resolve) => {
      socket.once('telemetry:ingested', (evt) => resolve(evt));
    });

    const postRes = await fetch(`${baseUrl}/api/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'sensor-temp-01',
        sensorType: 'temperature',
        value: 88.5,
        source: 'physical',
      }),
    });
    expect(postRes.status).toBe(201);

    const [telemetryEvt, alertEvt] = await Promise.all([receivedTelemetry, receivedAlert]);
    expect(telemetryEvt.reading.value).toBe(88.5);
    expect(alertEvt.deviceId).toBe('sensor-temp-01');
    expect(alertEvt.value).toBe(88.5);

    socket.disconnect();
  });

  it('handles 50 concurrent simulated users performing telemetry ingestion and API queries', async () => {
    const CONCURRENT_USERS = 50;
    const REQUESTS_PER_USER = 5;
    const latencies: number[] = [];
    let successCount = 0;
    let failureCount = 0;

    const startedAt = performance.now();

    const userTasks = Array.from({ length: CONCURRENT_USERS }, async (_, userIdx) => {
      for (let reqIdx = 0; reqIdx < REQUESTS_PER_USER; reqIdx++) {
        const t0 = performance.now();
        try {
          const ingest = await fetch(`${baseUrl}/api/telemetry`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              deviceId: `load-user-${userIdx}`,
              sensorType: 'temperature',
              value: 25 + ((userIdx + reqIdx) % 35),
              source: 'generated',
            }),
          });
          const status = await fetch(`${baseUrl}/api/system/status`);
          if (ingest.status === 201 && status.status === 200) {
            successCount += 1;
          } else {
            failureCount += 1;
          }
        } catch {
          failureCount += 1;
        }
        latencies.push(performance.now() - t0);
      }
    });

    await Promise.all(userTasks);
    const totalDurationMs = performance.now() - startedAt;
    latencies.sort((a, b) => a - b);
    const p95 =
      latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * 0.95) - 1)] ?? 0;

    expect(successCount).toBe(CONCURRENT_USERS * REQUESTS_PER_USER);
    expect(failureCount).toBe(0);
    expect(totalDurationMs).toBeGreaterThan(0);
    expect(p95).toBeLessThan(5000);
  });
});
