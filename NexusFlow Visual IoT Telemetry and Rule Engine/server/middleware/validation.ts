import dns from 'node:dns/promises';
import net from 'node:net';
import type { SensorType, TelemetryReading, TelemetrySourceKind } from '../../shared/types.ts';

const ALLOWED_SENSOR_TYPES: ReadonlySet<SensorType> = new Set([
  'temperature',
  'humidity',
  'pressure',
  'vibration',
]);

const ALLOWED_SOURCES: ReadonlySet<TelemetrySourceKind> = new Set([
  'physical',
  'generated',
  'benchmark',
]);

const DEFAULT_UNITS: Record<SensorType, string> = {
  temperature: '°C',
  humidity: '%',
  pressure: 'kPa',
  vibration: 'mm/s',
};

export interface PayloadValidationResult {
  valid: boolean;
  errors: string[];
  reading?: TelemetryReading;
}

export function hasDollarKeys(value: unknown): boolean {
  if (!value || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some(hasDollarKeys);
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k.startsWith('$') || hasDollarKeys(v)) {
      return true;
    }
  }
  return false;
}

export function validateTelemetryPayload(payload: unknown): PayloadValidationResult {
  const errors: string[] = [];

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, errors: ['Payload must be a JSON object.'] };
  }

  if (hasDollarKeys(payload)) {
    return { valid: false, errors: ['Payload contains disallowed operator keys ($).'] };
  }

  const raw = payload as Record<string, unknown>;

  if (typeof raw.deviceId !== 'string' || raw.deviceId.trim().length === 0) {
    errors.push('deviceId must be a non-empty string.');
  } else if (raw.deviceId.trim().length > 128 || !/^[a-zA-Z0-9._:-]+$/.test(raw.deviceId.trim())) {
    errors.push('deviceId may only contain alphanumeric characters, dots, underscores, colons, or hyphens (max 128 chars).');
  }

  const sensorTypeRaw = raw.sensorType;
  if (typeof sensorTypeRaw !== 'string' || !ALLOWED_SENSOR_TYPES.has(sensorTypeRaw as SensorType)) {
    errors.push(`sensorType must be one of: ${Array.from(ALLOWED_SENSOR_TYPES).join(', ')}.`);
  }

  const numericValue =
    typeof raw.value === 'number' ? raw.value : Number(raw.value);
  if (raw.value === undefined || raw.value === null || raw.value === '' || !Number.isFinite(numericValue)) {
    errors.push('value must be a finite number.');
  }

  let timestampIso = new Date().toISOString();
  if (raw.timestamp !== undefined && raw.timestamp !== null && raw.timestamp !== '') {
    const parsedDate = new Date(String(raw.timestamp));
    if (Number.isNaN(parsedDate.getTime())) {
      errors.push('timestamp must be a valid ISO-8601 date string or epoch value.');
    } else {
      timestampIso = parsedDate.toISOString();
    }
  }

  let source: TelemetrySourceKind = 'physical';
  if (raw.source !== undefined) {
    if (typeof raw.source !== 'string' || !ALLOWED_SOURCES.has(raw.source as TelemetrySourceKind)) {
      errors.push(`source must be one of: ${Array.from(ALLOWED_SOURCES).join(', ')}.`);
    } else {
      source = raw.source as TelemetrySourceKind;
    }
  } else if (raw.isGenerated === true) {
    source = 'generated';
  }

  const isGenerated =
    typeof raw.isGenerated === 'boolean'
      ? raw.isGenerated
      : source === 'generated' || source === 'benchmark';

  const sensorType = (sensorTypeRaw as SensorType) ?? 'temperature';
  const unit =
    typeof raw.unit === 'string' && raw.unit.trim().length > 0
      ? raw.unit.trim().slice(0, 24)
      : DEFAULT_UNITS[sensorType] ?? '';

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    reading: {
      deviceId: String(raw.deviceId).trim(),
      sensorType,
      value: numericValue,
      unit,
      timestamp: timestampIso,
      source,
      isGenerated,
      receivedAt: new Date().toISOString(),
    },
  };
}

function isRestrictedIpAddress(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (normalized.startsWith('::ffff:')) {
    return isRestrictedIpAddress(normalized.slice(7));
  }

  const version = net.isIP(normalized);
  if (version === 4) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (version === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true; // Link-local
    }
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) {
      return true; // Unique local address (ULA)
    }
    if (normalized.startsWith('ff')) {
      return true; // Multicast
    }
    return false;
  }

  return false;
}

export function isSafeWebhookTarget(rawUrl: string): { safe: boolean; reason?: string } {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { safe: false, reason: 'Webhook protocol must be http or https.' };
    }
    if (parsed.username || parsed.password) {
      return { safe: false, reason: 'Webhook URL must not embed credentials.' };
    }

    const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (
      !hostname ||
      hostname === 'localhost' ||
      hostname === 'metadata.google.internal' ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname.endsWith('.localhost')
    ) {
      return {
        safe: false,
        reason: `Webhook target "${hostname}" is a restricted local/internal address.`,
      };
    }

    if (net.isIP(hostname) !== 0 && isRestrictedIpAddress(hostname)) {
      return {
        safe: false,
        reason: `Webhook target IP "${hostname}" is a restricted private or loopback address.`,
      };
    }

    return { safe: true };
  } catch {
    return { safe: false, reason: 'Invalid webhook URL.' };
  }
}

export async function resolveSafeWebhookTarget(
  rawUrl: string
): Promise<{ safe: boolean; reason?: string }> {
  const staticCheck = isSafeWebhookTarget(rawUrl);
  if (!staticCheck.safe) {
    return staticCheck;
  }

  try {
    const parsed = new URL(rawUrl);
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (net.isIP(hostname) !== 0) {
      return staticCheck;
    }

    const records = await dns.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      return { safe: false, reason: `Could not resolve webhook host "${hostname}".` };
    }

    for (const record of records) {
      if (isRestrictedIpAddress(record.address)) {
        return {
          safe: false,
          reason: `Webhook host "${hostname}" resolved to restricted IP "${record.address}".`,
        };
      }
    }

    return { safe: true };
  } catch {
    return { safe: false, reason: 'DNS resolution failed for webhook target.' };
  }
}
