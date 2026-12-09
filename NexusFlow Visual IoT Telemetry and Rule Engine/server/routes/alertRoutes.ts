import { Router } from 'express';
import type { AlertSeverity, AlertStatus, AlertType } from '../../shared/types.ts';
import { alertService } from '../services/alertService.ts';

export const alertRoutes = Router();

alertRoutes.get('/', (req, res) => {
  const status =
    req.query.status === 'active' || req.query.status === 'resolved'
      ? (req.query.status as AlertStatus)
      : undefined;
  const severity =
    typeof req.query.severity === 'string' &&
    ['low', 'medium', 'high', 'critical'].includes(req.query.severity)
      ? (req.query.severity as AlertSeverity)
      : undefined;
  const alertType =
    typeof req.query.alertType === 'string' &&
    [
      'threshold_exceeded',
      'threshold_below_limit',
      'abnormal_telemetry',
      'pipeline_execution_failure',
    ].includes(req.query.alertType)
      ? (req.query.alertType as AlertType)
      : undefined;
  const pipelineId =
    typeof req.query.pipelineId === 'string' && req.query.pipelineId.trim()
      ? req.query.pipelineId.trim()
      : undefined;
  const deviceId =
    typeof req.query.deviceId === 'string' && req.query.deviceId.trim()
      ? req.query.deviceId.trim()
      : undefined;
  const limit =
    typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;

  const alerts = alertService.getAlerts({
    status,
    severity,
    alertType,
    pipelineId,
    deviceId,
    limit: Number.isFinite(limit) ? limit : 100,
  });

  res.json({
    ok: true,
    activeCount: alertService.getActiveCount(),
    count: alerts.length,
    alerts,
  });
});

function handleResolve(req: { params: { id: string }; body?: { note?: unknown } }, res: {
  status: (code: number) => { json: (body: unknown) => void };
  json: (body: unknown) => void;
}) {
  const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
  const updated = alertService.resolveAlert(req.params.id, note);
  if (!updated) {
    res.status(404).json({
      ok: false,
      error: `Alert "${req.params.id}" not found.`,
    });
    return;
  }
  res.json({
    ok: true,
    alert: updated,
    activeCount: alertService.getActiveCount(),
  });
}

alertRoutes.patch('/:id/resolve', handleResolve);
alertRoutes.post('/:id/resolve', handleResolve);
