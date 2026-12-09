import type { OperatorFunction } from 'rxjs';
import { map } from 'rxjs';
import type { AlertSeverity, StreamPacket, ThresholdOperatorKind } from '../../shared/types.ts';

export type ThresholdComparison = ThresholdOperatorKind;

const VALID_OPERATORS: ReadonlySet<ThresholdComparison> = new Set([
  'gt',
  'lt',
  'gte',
  'lte',
  'eq',
]);

const VALID_SEVERITIES: ReadonlySet<AlertSeverity> = new Set([
  'low',
  'medium',
  'high',
  'critical',
]);

export interface ThresholdConfig {
  operator: ThresholdComparison;
  value: number;
  label?: string;
  severity?: AlertSeverity;
}

export function validateThresholdConfig(config: unknown): ThresholdConfig {
  if (!config || typeof config !== 'object') {
    throw new Error('Threshold requires a configuration object.');
  }
  const raw = config as Record<string, unknown>;
  const operator = raw.operator as ThresholdComparison;

  if (typeof operator !== 'string' || !VALID_OPERATORS.has(operator)) {
    throw new Error(
      `Invalid Threshold operator "${String(raw.operator)}": supported operators are gt, gte, lt, lte, eq.`
    );
  }

  const thresholdValue =
    typeof raw.value === 'number' ? raw.value : Number(raw.value);

  if (
    raw.value === undefined ||
    raw.value === null ||
    raw.value === '' ||
    !Number.isFinite(thresholdValue)
  ) {
    throw new Error(
      `Invalid Threshold value "${String(raw.value)}": must be a finite number.`
    );
  }

  const severity =
    typeof raw.severity === 'string' && VALID_SEVERITIES.has(raw.severity as AlertSeverity)
      ? (raw.severity as AlertSeverity)
      : undefined;

  return {
    operator,
    value: thresholdValue,
    label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : undefined,
    severity,
  };
}

export function evaluateThreshold(
  readingValue: number,
  config: ThresholdConfig
): boolean {
  if (!Number.isFinite(readingValue)) {
    throw new Error(`Cannot evaluate threshold on non-finite value "${String(readingValue)}".`);
  }
  switch (config.operator) {
    case 'gt':
      return readingValue > config.value;
    case 'gte':
      return readingValue >= config.value;
    case 'lt':
      return readingValue < config.value;
    case 'lte':
      return readingValue <= config.value;
    case 'eq':
      return Math.abs(readingValue - config.value) < 1e-9;
  }
}

export function thresholdOperator(
  config: ThresholdConfig
): OperatorFunction<StreamPacket, StreamPacket> {
  const validated = validateThresholdConfig(config);

  return (source$) =>
    source$.pipe(
      map((packet) => {
        if (!packet || typeof packet.value !== 'number' || !Number.isFinite(packet.value)) {
          throw new Error(
            `Threshold received invalid numeric value "${String(packet?.value)}".`
          );
        }

        const breached = evaluateThreshold(packet.value, validated);
        return {
          ...packet,
          operator: 'threshold',
          thresholdValue: validated.value,
          thresholdOperator: validated.operator,
          thresholdSeverity: validated.severity ?? packet.thresholdSeverity,
          breached,
          evaluationStatus: breached ? 'BREACH' : 'OK',
          evaluatedAt: new Date().toISOString(),
          label: validated.label ?? packet.label,
        };
      })
    );
}
