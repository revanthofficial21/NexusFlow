import type { Observable } from 'rxjs';
import { filter, map, share } from 'rxjs';
import { NODE_REGISTRY } from '../../shared/nodeRegistry.ts';
import type {
  AlertSeverity,
  AlertType,
  NodeDefinition,
  PipelineAlertRecord,
  StreamPacket,
  SupportedNodeType,
  TelemetryReading,
  ThresholdOperatorKind,
} from '../../shared/types.ts';
import { resolveSafeWebhookTarget } from '../middleware/validation.ts';
import { averageOperator, validateAverageConfig } from '../operators/average.ts';
import {
  movingAverageOperator,
  validateMovingAverageConfig,
} from '../operators/movingAverage.ts';
import {
  thresholdOperator,
  validateThresholdConfig,
} from '../operators/threshold.ts';
import { smsProvider } from '../services/smsProvider.ts';

export interface CompilerContext {
  pipelineId: string;
  pipelineName: string;
  emitAlert: (alert: PipelineAlertRecord) => void;
  emitError: (nodeId: string, err: Error) => void;
}

export interface ExecutableNodeSpec {
  definition: NodeDefinition;
  buildSourceStream?: (
    telemetry$: Observable<TelemetryReading>,
    config: Record<string, unknown>,
    ctx?: Pick<CompilerContext, 'pipelineId' | 'pipelineName'>
  ) => Observable<StreamPacket>;
  buildTransformStream?: (
    upstream$: Observable<StreamPacket>,
    config: Record<string, unknown>
  ) => Observable<StreamPacket>;
  buildSinkStream?: (
    nodeId: string,
    upstream$: Observable<StreamPacket>,
    config: Record<string, unknown>,
    ctx: CompilerContext
  ) => Observable<StreamPacket>;
}

const OP_SYMBOL: Record<ThresholdOperatorKind, string> = {
  gt: '>',
  gte: '>=',
  lt: '<',
  lte: '<=',
  eq: '=',
};

function formatMessageTemplate(template: string, packet: StreamPacket): string {
  return template
    .replaceAll('{{deviceId}}', packet.deviceId)
    .replaceAll('{{sensorType}}', packet.sensorType)
    .replaceAll('{{value}}', String(packet.value))
    .replaceAll('{{rawValue}}', String(packet.rawValue))
    .replaceAll('{{unit}}', packet.unit)
    .replaceAll('{{threshold}}', String(packet.thresholdValue ?? 'N/A'));
}

function classifyThresholdAlertType(op?: ThresholdOperatorKind): AlertType {
  if (op === 'lt' || op === 'lte') {
    return 'threshold_below_limit';
  }
  return 'threshold_exceeded';
}

function buildTriggeredCondition(packet: StreamPacket): string {
  if (packet.thresholdOperator && packet.thresholdValue !== undefined) {
    const sym = OP_SYMBOL[packet.thresholdOperator] ?? '>';
    const prefix = packet.operator === 'movingAverage' ? 'MovingAvg' : 'Value';
    return `${prefix} ${packet.value}${packet.unit} ${sym} ${packet.thresholdValue}${packet.unit}`;
  }
  return `Stream reading ${packet.value}${packet.unit}`;
}

function resolveSeverity(raw: unknown): AlertSeverity {
  if (raw === 'low' || raw === 'medium' || raw === 'high' || raw === 'critical') {
    return raw;
  }
  return 'high';
}

export const SERVER_NODE_REGISTRY: Record<SupportedNodeType, ExecutableNodeSpec> = {
  sensor: {
    definition: NODE_REGISTRY.sensor,
    buildSourceStream: (telemetry$, config, ctx) => {
      const deviceIdFilter = String(config.deviceId ?? '*').trim();
      const sensorTypeFilter = String(config.sensorType ?? 'temperature').trim();
      const sourceFilter = String(config.sourceFilter ?? 'all').trim();

      return telemetry$.pipe(
        filter((reading) => {
          if (deviceIdFilter !== '*' && reading.deviceId !== deviceIdFilter) {
            return false;
          }
          if (sensorTypeFilter && reading.sensorType !== sensorTypeFilter) {
            return false;
          }
          if (sourceFilter === 'physical' && reading.isGenerated) {
            return false;
          }
          if (sourceFilter === 'generated' && !reading.isGenerated) {
            return false;
          }
          return true;
        }),
        map((reading, idx): StreamPacket => ({
          packetId: `${reading.deviceId}-${Date.now()}-${idx}`,
          pipelineId: ctx?.pipelineId,
          pipelineName: ctx?.pipelineName,
          deviceId: reading.deviceId,
          sensorType: reading.sensorType,
          unit: reading.unit || String(config.unit ?? ''),
          timestamp: reading.timestamp,
          source: reading.source,
          isGenerated: reading.isGenerated,
          rawValue: reading.value,
          value: reading.value,
          operator: 'sensor',
        })),
        share()
      );
    },
  },

  movingAverage: {
    definition: NODE_REGISTRY.movingAverage,
    buildTransformStream: (upstream$, config) => {
      const validated = validateMovingAverageConfig(config);
      return upstream$.pipe(movingAverageOperator(validated), share());
    },
  },

  average: {
    definition: NODE_REGISTRY.average,
    buildTransformStream: (upstream$, config) => {
      const validated = validateAverageConfig(config);
      return upstream$.pipe(averageOperator(validated), share());
    },
  },

  threshold: {
    definition: NODE_REGISTRY.threshold,
    buildTransformStream: (upstream$, config) => {
      const validated = validateThresholdConfig(config);
      return upstream$.pipe(thresholdOperator(validated), share());
    },
  },

  smsAlert: {
    definition: NODE_REGISTRY.smsAlert,
    buildSinkStream: (nodeId, upstream$, config, ctx) => {
      const phoneNumber = String(config.phoneNumber ?? '');
      const template = String(
        config.messageTemplate ??
          'Alert: {{deviceId}} reading {{value}}{{unit}} breached limit {{threshold}}{{unit}}'
      );
      const triggerOn = String(config.triggerOn ?? 'breach_only');
      const configuredSeverity =
        typeof config.severity === 'string' && config.severity.trim()
          ? config.severity.trim()
          : undefined;

      return upstream$.pipe(
        map((packet) => {
          const shouldTrigger =
            triggerOn === 'every_reading' ? true : packet.breached === true;

          if (shouldTrigger) {
            const nowIso = new Date().toISOString();
            const alertId = `ALT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
            const formattedMessage = formatMessageTemplate(template, packet);
            const providerStatus = smsProvider.getStatus();
            const severity = resolveSeverity(configuredSeverity ?? packet.thresholdSeverity);

            const baseAlert: PipelineAlertRecord = {
              id: alertId,
              pipelineId: ctx.pipelineId,
              pipelineName: ctx.pipelineName,
              nodeId,
              sinkType: 'smsAlert',
              alertType: classifyThresholdAlertType(packet.thresholdOperator),
              triggeredCondition: buildTriggeredCondition(packet),
              deviceId: packet.deviceId,
              sensorType: packet.sensorType,
              value: packet.value,
              actualValue: packet.value,
              rawValue: packet.rawValue,
              unit: packet.unit,
              threshold: packet.thresholdValue,
              thresholdValue: packet.thresholdValue,
              thresholdOperator: packet.thresholdOperator,
              breached: Boolean(packet.breached),
              severity,
              status: 'active',
              message: formattedMessage,
              target: phoneNumber,
              deliveryMode: providerStatus.mode === 'live_webhook' ? 'live_provider' : 'simulated',
              deliveryDetail:
                providerStatus.mode === 'live_webhook'
                  ? 'Dispatching via configured SMS webhook...'
                  : 'Simulated delivery (no external SMS carrier configured)',
              timestamp: nowIso,
              createdAt: nowIso,
              resolvedAt: null,
              resolutionNote: null,
              isGenerated: packet.isGenerated,
            };

            ctx.emitAlert(baseAlert);

            if (providerStatus.mode === 'live_webhook') {
              void smsProvider.send({
                to: phoneNumber,
                message: formattedMessage,
                metadata: {
                  alertId,
                  pipelineId: ctx.pipelineId,
                  deviceId: packet.deviceId,
                  value: packet.value,
                },
              });
            }
          }
          return packet;
        }),
        share()
      );
    },
  },

  webhook: {
    definition: NODE_REGISTRY.webhook,
    buildSinkStream: (nodeId, upstream$, config, ctx) => {
      const url = String(config.url ?? '').trim();
      const method = String(config.method ?? 'POST').toUpperCase() === 'PUT' ? 'PUT' : 'POST';
      const triggerOn = String(config.triggerOn ?? 'breach_only');
      const configuredSeverity =
        typeof config.severity === 'string' && config.severity.trim()
          ? config.severity.trim()
          : undefined;

      return upstream$.pipe(
        map((packet) => {
          const shouldTrigger =
            triggerOn === 'every_reading' ? true : packet.breached === true;

          if (shouldTrigger) {
            const alertId = `ALT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
            const severity = resolveSeverity(configuredSeverity ?? packet.thresholdSeverity);

            void (async () => {
              const safeCheck = await resolveSafeWebhookTarget(url);
              const nowIso = new Date().toISOString();
              if (!safeCheck.safe) {
                ctx.emitAlert({
                  id: alertId,
                  pipelineId: ctx.pipelineId,
                  pipelineName: ctx.pipelineName,
                  nodeId,
                  sinkType: 'webhook',
                  alertType: 'pipeline_execution_failure',
                  triggeredCondition: buildTriggeredCondition(packet),
                  deviceId: packet.deviceId,
                  sensorType: packet.sensorType,
                  value: packet.value,
                  actualValue: packet.value,
                  rawValue: packet.rawValue,
                  unit: packet.unit,
                  threshold: packet.thresholdValue,
                  thresholdValue: packet.thresholdValue,
                  thresholdOperator: packet.thresholdOperator,
                  breached: Boolean(packet.breached),
                  severity: 'high',
                  status: 'active',
                  message: `Webhook blocked: ${safeCheck.reason ?? 'restricted URL'}`,
                  target: url,
                  deliveryMode: 'http_failed',
                  deliveryDetail: safeCheck.reason,
                  timestamp: nowIso,
                  createdAt: nowIso,
                  resolvedAt: null,
                  resolutionNote: null,
                  isGenerated: packet.isGenerated,
                  error: safeCheck.reason,
                });
                return;
              }

              try {
                const response = await fetch(url, {
                  method,
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    source: 'NexusFlow',
                    pipelineId: ctx.pipelineId,
                    pipelineName: ctx.pipelineName,
                    nodeId,
                    packet,
                  }),
                  redirect: 'error',
                  signal: AbortSignal.timeout(4000),
                });
                ctx.emitAlert({
                  id: alertId,
                  pipelineId: ctx.pipelineId,
                  pipelineName: ctx.pipelineName,
                  nodeId,
                  sinkType: 'webhook',
                  alertType: response.ok
                    ? classifyThresholdAlertType(packet.thresholdOperator)
                    : 'pipeline_execution_failure',
                  triggeredCondition: buildTriggeredCondition(packet),
                  deviceId: packet.deviceId,
                  sensorType: packet.sensorType,
                  value: packet.value,
                  actualValue: packet.value,
                  rawValue: packet.rawValue,
                  unit: packet.unit,
                  threshold: packet.thresholdValue,
                  thresholdValue: packet.thresholdValue,
                  thresholdOperator: packet.thresholdOperator,
                  breached: Boolean(packet.breached),
                  severity,
                  status: 'active',
                  message: `Webhook ${method} returned HTTP ${response.status}`,
                  target: url,
                  deliveryMode: response.ok ? 'http_dispatched' : 'http_failed',
                  deliveryDetail: `HTTP ${response.status}`,
                  timestamp: nowIso,
                  createdAt: nowIso,
                  resolvedAt: null,
                  resolutionNote: null,
                  isGenerated: packet.isGenerated,
                  error: response.ok ? undefined : `HTTP ${response.status}`,
                });
              } catch (err) {
                const errMsg = err instanceof Error ? err.message : String(err);
                ctx.emitAlert({
                  id: alertId,
                  pipelineId: ctx.pipelineId,
                  pipelineName: ctx.pipelineName,
                  nodeId,
                  sinkType: 'webhook',
                  alertType: 'pipeline_execution_failure',
                  triggeredCondition: buildTriggeredCondition(packet),
                  deviceId: packet.deviceId,
                  sensorType: packet.sensorType,
                  value: packet.value,
                  actualValue: packet.value,
                  rawValue: packet.rawValue,
                  unit: packet.unit,
                  threshold: packet.thresholdValue,
                  thresholdValue: packet.thresholdValue,
                  thresholdOperator: packet.thresholdOperator,
                  breached: Boolean(packet.breached),
                  severity: 'high',
                  status: 'active',
                  message: `Webhook dispatch failed: ${errMsg}`,
                  target: url,
                  deliveryMode: 'http_failed',
                  deliveryDetail: errMsg,
                  timestamp: nowIso,
                  createdAt: nowIso,
                  resolvedAt: null,
                  resolutionNote: null,
                  isGenerated: packet.isGenerated,
                  error: errMsg,
                });
              }
            })();
          }

          return packet;
        }),
        share()
      );
    },
  },
};

export function getExecutableNodeSpec(type: string): ExecutableNodeSpec | undefined {
  if (!Object.prototype.hasOwnProperty.call(SERVER_NODE_REGISTRY, type)) {
    return undefined;
  }
  return SERVER_NODE_REGISTRY[type as SupportedNodeType];
}
