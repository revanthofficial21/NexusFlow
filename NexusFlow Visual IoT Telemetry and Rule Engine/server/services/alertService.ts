import type { Server as SocketIOServer } from 'socket.io';
import type {
  AlertSeverity,
  AlertStatus,
  AlertType,
  PipelineAlertRecord,
  SensorType,
  TelemetryReading,
} from '../../shared/types.ts';
import { getDatabaseStatus } from '../config/database.ts';
import { getAlertModel } from '../models/PersistenceModels.ts';

const MAX_ALERTS_MEMORY = 500;

const PHYSICAL_BOUNDS: Record<SensorType, { min: number; max: number }> = {
  temperature: { min: -55, max: 150 },
  humidity: { min: 0, max: 100 },
  pressure: { min: 0, max: 500 },
  vibration: { min: 0, max: 200 },
};

export interface AlertQueryFilters {
  status?: AlertStatus;
  severity?: AlertSeverity;
  alertType?: AlertType;
  pipelineId?: string;
  deviceId?: string;
  limit?: number;
}

class AlertService {
  private io: SocketIOServer | null = null;
  private alerts: PipelineAlertRecord[] = [];
  private lastValuesByKey = new Map<string, number>();

  attachSocketServer(io: SocketIOServer): void {
    this.io = io;
  }

  recordAlert(alert: PipelineAlertRecord): PipelineAlertRecord {
    const normalized: PipelineAlertRecord = {
      ...alert,
      actualValue: alert.actualValue ?? alert.value,
      threshold: alert.threshold ?? alert.thresholdValue,
      timestamp: alert.timestamp || alert.createdAt,
      createdAt: alert.createdAt || alert.timestamp,
      status: alert.status ?? 'active',
      severity: alert.severity ?? 'high',
    };

    this.alerts.unshift(normalized);
    if (this.alerts.length > MAX_ALERTS_MEMORY) {
      this.alerts.length = MAX_ALERTS_MEMORY;
    }

    this.io?.emit('pipeline:alert', normalized);
    this.io?.emit('alert:created', normalized);

    if (getDatabaseStatus().state === 'connected') {
      const AlertModel = getAlertModel();
      void AlertModel.create({
        alertId: normalized.id,
        pipelineId: normalized.pipelineId,
        pipelineName: normalized.pipelineName,
        nodeId: normalized.nodeId,
        sinkType: normalized.sinkType,
        alertType: normalized.alertType,
        triggeredCondition: normalized.triggeredCondition,
        deviceId: normalized.deviceId,
        sensorType: normalized.sensorType,
        value: normalized.value,
        actualValue: normalized.actualValue,
        rawValue: normalized.rawValue,
        unit: normalized.unit,
        threshold: normalized.threshold,
        thresholdOperator: normalized.thresholdOperator,
        breached: normalized.breached,
        severity: normalized.severity,
        status: normalized.status,
        message: normalized.message,
        target: normalized.target,
        deliveryMode: normalized.deliveryMode,
        deliveryDetail: normalized.deliveryDetail,
        timestamp: new Date(normalized.timestamp),
        resolvedAt: normalized.resolvedAt ? new Date(normalized.resolvedAt) : null,
        resolutionNote: normalized.resolutionNote ?? null,
        isGenerated: normalized.isGenerated,
        error: normalized.error,
      }).catch(() => {
        // Non-blocking persistence fallback
      });
    }

    return normalized;
  }

  detectAbnormalTelemetry(reading: TelemetryReading): PipelineAlertRecord | null {
    const bounds = PHYSICAL_BOUNDS[reading.sensorType];
    const key = `${reading.deviceId}:${reading.sensorType}`;
    const prev = this.lastValuesByKey.get(key);
    this.lastValuesByKey.set(key, reading.value);

    let reason: string | null = null;
    let severity: AlertSeverity = 'high';
    let limitRef: number | undefined;

    if (bounds && (reading.value < bounds.min || reading.value > bounds.max)) {
      reason = `Out-of-range ${reading.sensorType} reading (${reading.value}${reading.unit}, expected ${bounds.min}..${bounds.max}${reading.unit})`;
      severity = 'critical';
      limitRef = reading.value > bounds.max ? bounds.max : bounds.min;
    } else if (prev !== undefined && Math.abs(reading.value - prev) >= 40) {
      reason = `Sudden telemetry jump on ${reading.deviceId}: ${prev}${reading.unit} -> ${reading.value}${reading.unit}`;
      severity = 'medium';
      limitRef = prev;
    }

    if (!reason) {
      return null;
    }

    const nowIso = new Date().toISOString();
    return this.recordAlert({
      id: `ALT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      pipelineId: 'telemetry-ingestion',
      pipelineName: 'Telemetry Anomaly Guard',
      nodeId: 'anomaly-detector',
      sinkType: 'system',
      alertType: 'abnormal_telemetry',
      triggeredCondition: reason,
      deviceId: reading.deviceId,
      sensorType: reading.sensorType,
      value: reading.value,
      actualValue: reading.value,
      rawValue: reading.value,
      unit: reading.unit,
      threshold: limitRef,
      thresholdValue: limitRef,
      breached: true,
      severity,
      status: 'active',
      message: reason,
      target: 'system-alert-engine',
      deliveryMode: 'internal',
      deliveryDetail: 'Automated telemetry anomaly detection',
      timestamp: nowIso,
      createdAt: nowIso,
      resolvedAt: null,
      resolutionNote: null,
      isGenerated: reading.isGenerated,
    });
  }

  recordPipelineFailureAlert(params: {
    pipelineId: string;
    pipelineName: string;
    nodeId?: string;
    message: string;
  }): PipelineAlertRecord {
    const nowIso = new Date().toISOString();
    return this.recordAlert({
      id: `ALT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      pipelineId: params.pipelineId,
      pipelineName: params.pipelineName,
      nodeId: params.nodeId ?? 'compiler',
      sinkType: 'system',
      alertType: 'pipeline_execution_failure',
      triggeredCondition: params.message,
      deviceId: 'system',
      sensorType: 'temperature',
      value: 0,
      actualValue: 0,
      rawValue: 0,
      unit: '',
      breached: true,
      severity: 'critical',
      status: 'active',
      message: params.message,
      target: params.pipelineId,
      deliveryMode: 'internal',
      deliveryDetail: 'Pipeline failure diagnostic',
      timestamp: nowIso,
      createdAt: nowIso,
      resolvedAt: null,
      resolutionNote: null,
      isGenerated: false,
      error: params.message,
    });
  }

  getAlerts(filters: AlertQueryFilters = {}): PipelineAlertRecord[] {
    const limit = Math.max(1, Math.min(filters.limit ?? 100, MAX_ALERTS_MEMORY));
    return this.alerts
      .filter((a) => {
        if (filters.status && a.status !== filters.status) return false;
        if (filters.severity && a.severity !== filters.severity) return false;
        if (filters.alertType && a.alertType !== filters.alertType) return false;
        if (filters.pipelineId && a.pipelineId !== filters.pipelineId) return false;
        if (filters.deviceId && a.deviceId !== filters.deviceId) return false;
        return true;
      })
      .slice(0, limit);
  }

  getActiveCount(): number {
    return this.alerts.filter((a) => a.status === 'active').length;
  }

  resolveAlert(id: string, note?: string): PipelineAlertRecord | null {
    const target = this.alerts.find((a) => a.id === id);
    if (!target) {
      return null;
    }

    const nowIso = new Date().toISOString();
    target.status = 'resolved';
    target.resolvedAt = nowIso;
    target.resolutionNote = note?.trim() || 'Resolved by operator';

    this.io?.emit('alert:updated', target);

    if (getDatabaseStatus().state === 'connected') {
      const AlertModel = getAlertModel();
      void AlertModel.updateOne(
        { alertId: id },
        {
          $set: {
            status: 'resolved',
            resolvedAt: new Date(nowIso),
            resolutionNote: target.resolutionNote,
          },
        }
      ).catch(() => {
        // Non-blocking
      });
    }

    return { ...target };
  }

  clearAlerts(): void {
    this.alerts = [];
    this.lastValuesByKey.clear();
  }
}

export const alertService = new AlertService();
