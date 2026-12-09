import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './server/app.ts';
import {
  connectDatabase,
  disconnectDatabase,
  getDatabaseStatus,
  onDatabaseStatusChange,
} from './server/config/database.ts';
import { getEnvConfig } from './server/config/env.ts';
import { alertService } from './server/services/alertService.ts';
import { deviceService } from './server/services/deviceService.ts';
import { pipelineManager } from './server/services/pipelineManager.ts';
import { sensorGeneratorService } from './server/services/sensorGeneratorService.ts';
import { smsProvider } from './server/services/smsProvider.ts';
import {
  attachTelemetrySocketServer,
  getTotalIngestedCount,
} from './server/services/telemetryService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function bootstrap(): Promise<void> {
  const env = getEnvConfig();
  const app = createApiApp();
  const httpServer = http.createServer(app);

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    },
  });

  pipelineManager.attachSocketServer(io);
  sensorGeneratorService.attachSocketServer(io);
  alertService.attachSocketServer(io);
  deviceService.attachSocketServer(io);
  attachTelemetrySocketServer(io);

  onDatabaseStatusChange((dbStatus) => {
    io.emit('db:status', dbStatus);
  });

  io.on('connection', (socket) => {
    socket.emit('system:init', {
      database: getDatabaseStatus(),
      smsProvider: smsProvider.getStatus(),
      pipeline: pipelineManager.getStatus(),
      pipelines: pipelineManager.listPipelines(),
      generator: sensorGeneratorService.getStatus(),
      devices: deviceService.listDevices(),
      results: pipelineManager.getResults(40),
      alerts: alertService.getAlerts({ limit: 60 }),
      logs: pipelineManager.getLogs({ limit: 60 }),
      telemetryCount: getTotalIngestedCount(),
    });
  });

  if (env.nodeEnv !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: process.env.DISABLE_HMR !== 'true' },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Connect MongoDB if MONGODB_URI is configured; otherwise run in Local/Demo Mode with in-memory fallback
  const dbStatus = await connectDatabase();
  if (dbStatus.state === 'connected') {
    console.log(
      `[NexusFlow] MongoDB connected (${dbStatus.dbName}.${dbStatus.collectionName}, timeSeries=${dbStatus.isTimeSeries})`
    );
  } else if (dbStatus.state === 'not_configured') {
    console.log(
      '[NexusFlow] MongoDB: Not Configured — running in Local/Demo Mode with in-memory telemetry storage.'
    );
  } else {
    console.warn(`[NexusFlow] MongoDB unavailable (${dbStatus.lastError}) — using in-memory fallback.`);
  }

  httpServer.listen(env.port, '0.0.0.0', () => {
    console.log(`[NexusFlow] Server listening on http://0.0.0.0:${env.port}`);
  });

  const shutdown = async () => {
    sensorGeneratorService.stop();
    pipelineManager.stopAll();
    io.close();
    httpServer.close();
    await disconnectDatabase().catch(() => {});
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

bootstrap().catch((err) => {
  console.error('[NexusFlow] Fatal startup error:', err);
  process.exit(1);
});
