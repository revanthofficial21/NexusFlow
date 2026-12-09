import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createDefaultPipelineGraph } from '../../shared/nodeRegistry.ts';
import { createApiApp } from '../app.ts';

const app = createApiApp();

describe('Express API & Service Integration', () => {
  it('GET /api/health and /api/system/status return real backend and DB status', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.ok).toBe(true);
    expect(health.body.database).toBeDefined();

    const sys = await request(app).get('/api/system/status');
    expect(sys.status).toBe(200);
    expect(sys.body.backendConnected).toBe(true);
    expect(['connected', 'not_configured', 'disconnected', 'connecting', 'error']).toContain(
      sys.body.database.state
    );
  });

  it('GET /api/pipelines/nodes returns all registered nodes', async () => {
    const res = await request(app).get('/api/pipelines/nodes');
    expect(res.status).toBe(200);
    expect(res.body.nodes.length).toBeGreaterThanOrEqual(6);
  });

  it('POST /api/pipelines/validate validates valid graphs and rejects invalid ones', async () => {
    const validGraph = createDefaultPipelineGraph();
    const okRes = await request(app)
      .post('/api/pipelines/validate')
      .send({ graph: validGraph });
    expect(okRes.status).toBe(200);
    expect(okRes.body.validation.valid).toBe(true);

    const invalidGraph = {
      version: '1.0.0',
      name: 'Broken',
      nodes: [{ id: 'n1', type: 'movingAverage', position: { x: 0, y: 0 }, data: { config: { windowSize: 0 } } }],
      edges: [],
    };
    const badRes = await request(app)
      .post('/api/pipelines/validate')
      .send({ graph: invalidGraph });
    expect(badRes.status).toBe(400);
    expect(badRes.body.validation.valid).toBe(false);
    expect(badRes.body.validation.errors.length).toBeGreaterThan(0);
  });

  it('compiles, starts, executes telemetry, and stops a dynamic pipeline via API', async () => {
    const graph = createDefaultPipelineGraph();
    const ma = graph.nodes.find((n) => n.id === 'node-ma-1')!;
    ma.data.config = { windowSize: 2 };
    const th = graph.nodes.find((n) => n.id === 'node-threshold-1')!;
    th.data.config = { operator: 'gt', value: 25, label: 'API Test Guard' };

    const startRes = await request(app).post('/api/pipelines/start').send({ graph });
    expect(startRes.status).toBe(200);
    expect(startRes.body.status.state).toBe('running');

    const inject1 = await request(app).post('/api/pipelines/inject').send({
      deviceId: 'sensor-temp-01',
      sensorType: 'temperature',
      value: 20,
      source: 'generated',
    });
    expect(inject1.status).toBe(200);

    const inject2 = await request(app).post('/api/pipelines/inject').send({
      deviceId: 'sensor-temp-01',
      sensorType: 'temperature',
      value: 40,
      source: 'generated',
    });
    expect(inject2.status).toBe(200);

    const resultsRes = await request(app).get('/api/pipelines/results');
    expect(resultsRes.status).toBe(200);
    expect(resultsRes.body.results.length).toBeGreaterThanOrEqual(2);
    expect(resultsRes.body.results[0].packet.value).toBe(30);
    expect(resultsRes.body.results[0].packet.breached).toBe(true);
    expect(resultsRes.body.alerts.length).toBeGreaterThanOrEqual(1);

    const stopRes = await request(app).post('/api/pipelines/stop');
    expect(stopRes.status).toBe(200);
    expect(stopRes.body.status.state).toBe('stopped');
  });

  it('rejects invalid telemetry payloads with HTTP 400 including NoSQL injection attempts', async () => {
    const missingDevice = await request(app).post('/api/telemetry').send({
      sensorType: 'temperature',
      value: 25,
    });
    expect(missingDevice.status).toBe(400);

    const badValue = await request(app).post('/api/telemetry').send({
      deviceId: 'dev-1',
      sensorType: 'temperature',
      value: 'not-a-number',
    });
    expect(badValue.status).toBe(400);

    const nosqlInjection = await request(app).post('/api/telemetry').send({
      deviceId: 'dev-1',
      sensorType: 'temperature',
      value: 22,
      $where: 'malicious',
    });
    expect(nosqlInjection.status).toBe(400);
  });

  it('persists and queries telemetry via in-memory fallback when MongoDB is not configured', async () => {
    const health = await request(app).get('/api/health');
    if (health.body.database.state !== 'connected') {
      const deviceId = `fallback-dev-${Date.now()}`;
      const postRes = await request(app).post('/api/telemetry').send({
        deviceId,
        sensorType: 'temperature',
        value: 28.4,
        source: 'generated',
      });
      expect(postRes.status).toBe(201);
      expect(postRes.body.ok).toBe(true);
      expect(postRes.body.storedInDb).toBe(false);
      expect(postRes.body.storedInMemory).toBe(true);
      expect(postRes.body.storageBackend).toBe('in_memory');
      expect(postRes.body.pipelineForwarded).toBe(true);

      const getRes = await request(app).get(`/api/telemetry?deviceId=${deviceId}`);
      expect(getRes.status).toBe(200);
      expect(getRes.body.source).toBe('in_memory');
      expect(getRes.body.readings.length).toBe(1);
      expect(getRes.body.readings[0].value).toBe(28.4);
    }
  });

  it('starts and stops the Sensor Data Generator and tags readings as generated', async () => {
    const start = await request(app).post('/api/generator/start').send({
      deviceId: 'gen-test-01',
      sensorType: 'temperature',
      intervalMs: 250,
    });
    expect(start.status).toBe(200);
    expect(start.body.generator.running).toBe(true);
    expect(start.body.generator.lastReading.isGenerated).toBe(true);
    expect(start.body.generator.lastReading.source).toBe('generated');

    const stop = await request(app).post('/api/generator/stop');
    expect(stop.status).toBe(200);
    expect(stop.body.generator.running).toBe(false);
  });

  it('runs the Ingestion Performance Benchmark and returns real measured metrics', async () => {
    const res = await request(app).post('/api/benchmark/run').send({
      totalReadings: 100,
      concurrency: 10,
      mode: 'pipeline',
    });
    expect(res.status).toBe(200);
    expect(res.body.report.totalReadings).toBe(100);
    expect(res.body.report.successfulReadings).toBe(100);
    expect(res.body.report.durationMs).toBeGreaterThan(0);
    expect(res.body.report.throughputPerSec).toBeGreaterThan(0);
  });

  it('supports multi-pipeline CRUD, concurrent execution, and execution logs', async () => {
    const graphA = createDefaultPipelineGraph();
    graphA.id = undefined;
    graphA.name = 'High Temp 80C Guard';
    graphA.nodes.find((n) => n.id === 'node-ma-1')!.data.config = { windowSize: 2 };
    graphA.nodes.find((n) => n.id === 'node-threshold-1')!.data.config = {
      operator: 'gt',
      value: 80,
      label: 'Overheat',
    };

    const createRes = await request(app).post('/api/pipelines').send({ graph: graphA });
    expect(createRes.status).toBe(201);
    const idA = createRes.body.pipeline.id as string;

    const listRes = await request(app).get('/api/pipelines');
    expect(listRes.status).toBe(200);
    expect(listRes.body.pipelines.some((p: { id: string }) => p.id === idA)).toBe(true);

    const execRes = await request(app).post(`/api/pipelines/${idA}/execute`);
    expect(execRes.status).toBe(200);
    expect(execRes.body.status.state).toBe('running');

    await request(app).post('/api/telemetry').send({
      deviceId: 'sensor-temp-01',
      sensorType: 'temperature',
      value: 84,
      source: 'physical',
    });
    await request(app).post('/api/telemetry').send({
      deviceId: 'sensor-temp-01',
      sensorType: 'temperature',
      value: 86,
      source: 'physical',
    });

    const logsRes = await request(app).get(`/api/pipelines/${idA}/logs`);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.logs.length).toBeGreaterThanOrEqual(2);

    const stopRes = await request(app).post(`/api/pipelines/${idA}/stop`);
    expect(stopRes.status).toBe(200);
    expect(stopRes.body.status.state).toBe('stopped');

    const delRes = await request(app).delete(`/api/pipelines/${idA}`);
    expect(delRes.status).toBe(200);
  });

  it('registers and tracks devices and manages alerts including abnormal telemetry & resolution', async () => {
    const regRes = await request(app).post('/api/devices').send({
      deviceId: 'turbine-probe-09',
      name: 'Turbine Probe 09',
      sensorType: 'temperature',
      location: 'Bay 4',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.device.deviceId).toBe('turbine-probe-09');

    // Trigger an out-of-range abnormal telemetry alert (> 150C)
    const anomalyIngest = await request(app).post('/api/telemetry').send({
      deviceId: 'turbine-probe-09',
      sensorType: 'temperature',
      value: 215,
      source: 'physical',
    });
    expect(anomalyIngest.status).toBe(201);

    const devRes = await request(app).get('/api/devices');
    expect(devRes.status).toBe(200);
    const tracked = devRes.body.devices.find(
      (d: { deviceId: string }) => d.deviceId === 'turbine-probe-09'
    );
    expect(tracked).toBeDefined();
    expect(tracked.lastValue).toBe(215);

    const alertsRes = await request(app).get('/api/alerts?alertType=abnormal_telemetry');
    expect(alertsRes.status).toBe(200);
    const anomalyAlert = alertsRes.body.alerts.find(
      (a: { deviceId: string }) => a.deviceId === 'turbine-probe-09'
    );
    expect(anomalyAlert).toBeDefined();
    expect(anomalyAlert.status).toBe('active');

    const resolveRes = await request(app)
      .patch(`/api/alerts/${anomalyAlert.id}/resolve`)
      .send({ note: 'Sensor recalibrated' });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.alert.status).toBe('resolved');
    expect(resolveRes.body.alert.resolutionNote).toBe('Sensor recalibrated');
  });

  it('blocks SSRF webhook URLs targeting loopback, private, link-local, or non-HTTP schemes', async () => {
    const { isSafeWebhookTarget } = await import('../middleware/validation.ts');
    expect(isSafeWebhookTarget('http://localhost:8080/hook').safe).toBe(false);
    expect(isSafeWebhookTarget('http://127.0.0.1/hook').safe).toBe(false);
    expect(isSafeWebhookTarget('http://169.254.169.254/latest/meta-data').safe).toBe(false);
    expect(isSafeWebhookTarget('http://10.0.0.5/internal').safe).toBe(false);
    expect(isSafeWebhookTarget('http://192.168.1.10/admin').safe).toBe(false);
    expect(isSafeWebhookTarget('http://[::1]:3000/').safe).toBe(false);
    expect(isSafeWebhookTarget('file:///etc/passwd').safe).toBe(false);
    expect(isSafeWebhookTarget('https://hooks.example.com/nexusflow').safe).toBe(true);
  });
});
