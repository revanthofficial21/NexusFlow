import { Router } from 'express';
import type { SensorType, TelemetrySourceKind } from '../../shared/types.ts';
import { hasDollarKeys } from '../middleware/validation.ts';
import { deviceService } from '../services/deviceService.ts';

export const deviceRoutes = Router();

const ALLOWED_SENSORS: ReadonlySet<SensorType> = new Set([
  'temperature',
  'humidity',
  'pressure',
  'vibration',
]);

deviceRoutes.get('/', (_req, res) => {
  const devices = deviceService.listDevices();
  res.json({
    ok: true,
    count: devices.length,
    devices,
  });
});

deviceRoutes.post('/', (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) || hasDollarKeys(body)) {
    res.status(400).json({ ok: false, error: 'Invalid device registration payload.' });
    return;
  }

  const rawId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
  if (!rawId || rawId.length > 128 || !/^[a-zA-Z0-9._:-]+$/.test(rawId)) {
    res.status(400).json({
      ok: false,
      error: 'deviceId must be a valid identifier (alphanumeric, dots, underscores, colons, hyphens).',
    });
    return;
  }

  const sensorType =
    typeof body.sensorType === 'string' && ALLOWED_SENSORS.has(body.sensorType as SensorType)
      ? (body.sensorType as SensorType)
      : 'temperature';

  const source: TelemetrySourceKind =
    body.source === 'generated' ? 'generated' : 'physical';

  const device = deviceService.registerDevice({
    deviceId: rawId,
    name: typeof body.name === 'string' ? body.name : undefined,
    sensorType,
    unit: typeof body.unit === 'string' ? body.unit : undefined,
    location: typeof body.location === 'string' ? body.location : undefined,
    source,
  });

  res.status(201).json({
    ok: true,
    device,
  });
});
