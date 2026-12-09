import { Router } from 'express';
import { getDatabaseStatus } from '../config/database.ts';
import { alertService } from '../services/alertService.ts';
import { deviceService } from '../services/deviceService.ts';
import { pipelineManager } from '../services/pipelineManager.ts';
import { sensorGeneratorService } from '../services/sensorGeneratorService.ts';
import { smsProvider } from '../services/smsProvider.ts';
import { getTotalIngestedCount } from '../services/telemetryService.ts';

export const healthRoutes = Router();

healthRoutes.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'NexusFlow Backend',
    timestamp: new Date().toISOString(),
    database: getDatabaseStatus(),
    smsProvider: smsProvider.getStatus(),
  });
});

healthRoutes.get('/system/status', (_req, res) => {
  res.json({
    ok: true,
    backendConnected: true,
    timestamp: new Date().toISOString(),
    database: getDatabaseStatus(),
    smsProvider: smsProvider.getStatus(),
    pipeline: pipelineManager.getStatus(),
    pipelineSummary: pipelineManager.getAggregateStats(),
    pipelines: pipelineManager.listPipelines(),
    generator: sensorGeneratorService.getStatus(),
    devices: deviceService.listDevices(),
    activeAlertCount: alertService.getActiveCount(),
    telemetryCount: getTotalIngestedCount(),
  });
});
