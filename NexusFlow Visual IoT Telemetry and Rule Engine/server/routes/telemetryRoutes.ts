import { Router } from 'express';
import type { SensorType, TelemetrySourceKind } from '../../shared/types.ts';
import {
  getRecentStreamReadings,
  ingestTelemetryBatch,
  ingestTelemetryReading,
  queryTelemetryRecords,
} from '../services/telemetryService.ts';

export const telemetryRoutes = Router();

telemetryRoutes.post('/', async (req, res, next) => {
  try {
    const outcome = await ingestTelemetryReading(req.body, {
      forwardToPipeline: true,
    });
    res.status(outcome.statusCode).json({
      ok: outcome.ok,
      storedInDb: outcome.storedInDb,
      storedInMemory: outcome.storedInMemory,
      storageBackend: outcome.storageBackend,
      pipelineForwarded: outcome.pipelineForwarded,
      reading: outcome.reading,
      errors: outcome.errors,
      error: outcome.error,
    });
  } catch (err) {
    next(err);
  }
});

telemetryRoutes.post('/batch', async (req, res, next) => {
  try {
    const readings = Array.isArray(req.body) ? req.body : req.body?.readings;
    const outcome = await ingestTelemetryBatch(readings);
    res.status(outcome.statusCode).json(outcome);
  } catch (err) {
    next(err);
  }
});

telemetryRoutes.get('/', async (req, res, next) => {
  try {
    const deviceId =
      typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined;
    const sensorType =
      typeof req.query.sensorType === 'string'
        ? (req.query.sensorType as SensorType)
        : undefined;
    const source =
      typeof req.query.source === 'string'
        ? (req.query.source as TelemetrySourceKind)
        : undefined;
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    const limit =
      typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;

    const result = await queryTelemetryRecords({
      deviceId,
      sensorType,
      source,
      from,
      to,
      limit: Number.isFinite(limit) ? limit : 50,
    });

    res.status(result.statusCode).json({
      ok: result.ok,
      source: result.source,
      count: result.readings.length,
      readings: result.readings,
      error: result.error,
    });
  } catch (err) {
    next(err);
  }
});

telemetryRoutes.get('/stream-buffer', (req, res) => {
  const limit =
    typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
  const readings = getRecentStreamReadings(Number.isFinite(limit) ? limit : 50);
  res.json({
    ok: true,
    source: 'runtime_stream_buffer',
    count: readings.length,
    readings,
  });
});
