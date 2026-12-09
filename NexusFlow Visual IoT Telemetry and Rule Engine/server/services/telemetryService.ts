import type { Server as SocketIOServer } from 'socket.io';
import { Subject } from 'rxjs';
import type { SensorType, TelemetryReading, TelemetrySourceKind } from '../../shared/types.ts';
import { getDatabaseStatus } from '../config/database.ts';
import { validateTelemetryPayload } from '../middleware/validation.ts';
import { getTelemetryModel } from '../models/Telemetry.ts';
import { alertService } from './alertService.ts';
import { deviceService } from './deviceService.ts';

export const telemetryBus$ = new Subject<TelemetryReading>();

let telemetryIo: SocketIOServer | null = null;
let totalIngestedCount = 0;

export function attachTelemetrySocketServer(io: SocketIOServer): void {
  telemetryIo = io;
}

export function getTotalIngestedCount(): number {
  return totalIngestedCount;
}

const MAX_RECENT_STREAM = 120;
const recentStreamBuffer: TelemetryReading[] = [];

const MAX_IN_MEMORY_STORE = 5000;
const inMemoryTelemetryStore: TelemetryReading[] = [];

function recordInStreamBuffer(reading: TelemetryReading): void {
  recentStreamBuffer.unshift(reading);
  if (recentStreamBuffer.length > MAX_RECENT_STREAM) {
    recentStreamBuffer.length = MAX_RECENT_STREAM;
  }
}

function saveToInMemoryStore(reading: TelemetryReading): TelemetryReading {
  const storedReading: TelemetryReading = {
    ...reading,
    id:
      reading.id ??
      `mem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
  };
  inMemoryTelemetryStore.unshift(storedReading);
  if (inMemoryTelemetryStore.length > MAX_IN_MEMORY_STORE) {
    inMemoryTelemetryStore.length = MAX_IN_MEMORY_STORE;
  }
  return storedReading;
}

export function clearInMemoryTelemetryStore(): void {
  inMemoryTelemetryStore.length = 0;
}

export function getRecentStreamReadings(limit = 50): TelemetryReading[] {
  return recentStreamBuffer.slice(0, Math.max(1, Math.min(limit, MAX_RECENT_STREAM)));
}

export interface IngestOutcome {
  ok: boolean;
  statusCode: number;
  storedInDb: boolean;
  storedInMemory: boolean;
  storageBackend: 'mongodb' | 'in_memory' | 'none';
  pipelineForwarded: boolean;
  reading?: TelemetryReading;
  errors?: string[];
  error?: string;
}

export async function ingestTelemetryReading(
  payload: unknown,
  options: {
    forwardToPipeline?: boolean;
    skipDbWrite?: boolean;
    skipBroadcast?: boolean;
    skipAnomalyCheck?: boolean;
  } = {}
): Promise<IngestOutcome> {
  const validation = validateTelemetryPayload(payload);
  if (!validation.valid || !validation.reading) {
    return {
      ok: false,
      statusCode: 400,
      storedInDb: false,
      storedInMemory: false,
      storageBackend: 'none',
      pipelineForwarded: false,
      errors: validation.errors,
      error: validation.errors.join(' '),
    };
  }

  const reading = validation.reading;
  const forwardToPipeline = options.forwardToPipeline !== false;
  totalIngestedCount += 1;

  if (!options.skipAnomalyCheck) {
    deviceService.recordDeviceReading(reading);
    alertService.detectAbnormalTelemetry(reading);
  }

  if (forwardToPipeline) {
    recordInStreamBuffer(reading);
    telemetryBus$.next(reading);
  }

  if (options.skipDbWrite) {
    if (!options.skipBroadcast && forwardToPipeline) {
      telemetryIo?.emit('telemetry:ingested', {
        reading,
        storedInDb: false,
        storedInMemory: false,
        storageBackend: 'none',
      });
    }
    return {
      ok: true,
      statusCode: 200,
      storedInDb: false,
      storedInMemory: false,
      storageBackend: 'none',
      pipelineForwarded: forwardToPipeline,
      reading,
    };
  }

  const dbStatus = getDatabaseStatus();
  if (dbStatus.state === 'connected') {
    try {
      const TelemetryModel = getTelemetryModel();
      const doc = await TelemetryModel.create({
        timestamp: new Date(reading.timestamp),
        metadata: {
          deviceId: reading.deviceId,
          sensorType: reading.sensorType,
          unit: reading.unit,
          source: reading.source,
          isGenerated: reading.isGenerated,
        },
        value: reading.value,
        receivedAt: new Date(reading.receivedAt ?? Date.now()),
      });

      const savedReading = {
        ...reading,
        id: String(doc._id),
      };

      if (!options.skipBroadcast) {
        telemetryIo?.emit('telemetry:ingested', {
          reading: savedReading,
          storedInDb: true,
          storedInMemory: false,
          storageBackend: 'mongodb',
        });
      }

      return {
        ok: true,
        statusCode: 201,
        storedInDb: true,
        storedInMemory: false,
        storageBackend: 'mongodb',
        pipelineForwarded: forwardToPipeline,
        reading: savedReading,
      };
    } catch (err) {
      // Fallback to in-memory storage if a connected MongoDB write fails
      const memReading = saveToInMemoryStore(reading);
      if (!options.skipBroadcast) {
        telemetryIo?.emit('telemetry:ingested', {
          reading: memReading,
          storedInDb: false,
          storedInMemory: true,
          storageBackend: 'in_memory',
        });
      }
      return {
        ok: true,
        statusCode: 201,
        storedInDb: false,
        storedInMemory: true,
        storageBackend: 'in_memory',
        pipelineForwarded: forwardToPipeline,
        reading: memReading,
        error: `MongoDB write failed; stored in in-memory fallback (${err instanceof Error ? err.message : String(err)}).`,
      };
    }
  }

  // Local / Demo Mode: MongoDB not configured or unavailable -> persist in-memory fallback
  const memReading = saveToInMemoryStore(reading);
  if (!options.skipBroadcast) {
    telemetryIo?.emit('telemetry:ingested', {
      reading: memReading,
      storedInDb: false,
      storedInMemory: true,
      storageBackend: 'in_memory',
    });
  }
  return {
    ok: true,
    statusCode: 201,
    storedInDb: false,
    storedInMemory: true,
    storageBackend: 'in_memory',
    pipelineForwarded: forwardToPipeline,
    reading: memReading,
  };
}

export interface BatchIngestOutcome {
  ok: boolean;
  statusCode: number;
  acceptedCount: number;
  rejectedCount: number;
  storedInDbCount: number;
  storedInMemoryCount: number;
  storageBackend: 'mongodb' | 'in_memory' | 'none';
  pipelineForwardedCount: number;
  invalidItems: Array<{ index: number; errors: string[] }>;
  error?: string;
}

export async function ingestTelemetryBatch(
  items: unknown[]
): Promise<BatchIngestOutcome> {
  if (!Array.isArray(items) || items.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      acceptedCount: 0,
      rejectedCount: 0,
      storedInDbCount: 0,
      storedInMemoryCount: 0,
      storageBackend: 'none',
      pipelineForwardedCount: 0,
      invalidItems: [],
      error: 'Request body must include a non-empty "readings" array.',
    };
  }

  const validReadings: TelemetryReading[] = [];
  const invalidItems: Array<{ index: number; errors: string[] }> = [];

  for (let i = 0; i < items.length; i++) {
    const res = validateTelemetryPayload(items[i]);
    if (res.valid && res.reading) {
      validReadings.push(res.reading);
    } else {
      invalidItems.push({ index: i, errors: res.errors });
    }
  }

  if (validReadings.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      acceptedCount: 0,
      rejectedCount: invalidItems.length,
      storedInDbCount: 0,
      storedInMemoryCount: 0,
      storageBackend: 'none',
      pipelineForwardedCount: 0,
      invalidItems,
      error: 'All telemetry items failed validation.',
    };
  }

  for (const reading of validReadings) {
    totalIngestedCount += 1;
    deviceService.recordDeviceReading(reading);
    alertService.detectAbnormalTelemetry(reading);
    recordInStreamBuffer(reading);
    telemetryBus$.next(reading);
    telemetryIo?.emit('telemetry:ingested', {
      reading,
      storedInDb: false,
      storedInMemory: true,
      storageBackend: getDatabaseStatus().state === 'connected' ? 'mongodb' : 'in_memory',
    });
  }

  const dbStatus = getDatabaseStatus();
  if (dbStatus.state === 'connected') {
    try {
      const TelemetryModel = getTelemetryModel();
      const docs = validReadings.map((r) => ({
        timestamp: new Date(r.timestamp),
        metadata: {
          deviceId: r.deviceId,
          sensorType: r.sensorType,
          unit: r.unit,
          source: r.source,
          isGenerated: r.isGenerated,
        },
        value: r.value,
        receivedAt: new Date(r.receivedAt ?? Date.now()),
      }));

      const inserted = await TelemetryModel.insertMany(docs, { ordered: false });
      return {
        ok: true,
        statusCode: 201,
        acceptedCount: validReadings.length,
        rejectedCount: invalidItems.length,
        storedInDbCount: inserted.length,
        storedInMemoryCount: 0,
        storageBackend: 'mongodb',
        pipelineForwardedCount: validReadings.length,
        invalidItems,
      };
    } catch {
      // Fallback to in-memory store below
    }
  }

  for (const reading of validReadings) {
    saveToInMemoryStore(reading);
  }

  return {
    ok: true,
    statusCode: 201,
    acceptedCount: validReadings.length,
    rejectedCount: invalidItems.length,
    storedInDbCount: 0,
    storedInMemoryCount: validReadings.length,
    storageBackend: 'in_memory',
    pipelineForwardedCount: validReadings.length,
    invalidItems,
  };
}

export interface TelemetryQueryFilters {
  deviceId?: string;
  sensorType?: SensorType;
  source?: TelemetrySourceKind;
  from?: string;
  to?: string;
  limit?: number;
}

function queryInMemoryFallback(filters: TelemetryQueryFilters): TelemetryReading[] {
  const limit = Math.max(1, Math.min(filters.limit ?? 50, 500));
  const fromMs = filters.from ? new Date(filters.from).getTime() : null;
  const toMs = filters.to ? new Date(filters.to).getTime() : null;

  const matched: TelemetryReading[] = [];
  for (const r of inMemoryTelemetryStore) {
    if (filters.deviceId && filters.deviceId.trim() && r.deviceId !== filters.deviceId.trim()) {
      continue;
    }
    if (filters.sensorType && r.sensorType !== filters.sensorType) {
      continue;
    }
    if (filters.source && r.source !== filters.source) {
      continue;
    }
    const ts = new Date(r.timestamp).getTime();
    if (fromMs !== null && !Number.isNaN(fromMs) && ts < fromMs) {
      continue;
    }
    if (toMs !== null && !Number.isNaN(toMs) && ts > toMs) {
      continue;
    }
    matched.push(r);
    if (matched.length >= limit) {
      break;
    }
  }
  return matched;
}

export async function queryTelemetryRecords(filters: TelemetryQueryFilters): Promise<{
  ok: boolean;
  statusCode: number;
  source: 'mongodb' | 'in_memory';
  readings: TelemetryReading[];
  error?: string;
}> {
  const dbStatus = getDatabaseStatus();
  if (dbStatus.state !== 'connected') {
    return {
      ok: true,
      statusCode: 200,
      source: 'in_memory',
      readings: queryInMemoryFallback(filters),
    };
  }

  const query: Record<string, unknown> = {};
  if (filters.deviceId && filters.deviceId.trim()) {
    query['metadata.deviceId'] = filters.deviceId.trim();
  }
  if (filters.sensorType) {
    query['metadata.sensorType'] = filters.sensorType;
  }
  if (filters.source) {
    query['metadata.source'] = filters.source;
  }

  if (filters.from || filters.to) {
    const range: Record<string, Date> = {};
    if (filters.from) {
      const d = new Date(filters.from);
      if (!Number.isNaN(d.getTime())) range.$gte = d;
    }
    if (filters.to) {
      const d = new Date(filters.to);
      if (!Number.isNaN(d.getTime())) range.$lte = d;
    }
    if (Object.keys(range).length > 0) {
      query.timestamp = range;
    }
  }

  const limit = Math.max(1, Math.min(filters.limit ?? 50, 500));

  try {
    const TelemetryModel = getTelemetryModel();
    const docs = await TelemetryModel.find(query)
      .sort({ timestamp: -1 })
      .limit(limit)
      .lean();

    const readings: TelemetryReading[] = docs.map((doc) => ({
      id: String(doc._id),
      deviceId: doc.metadata.deviceId,
      sensorType: doc.metadata.sensorType,
      value: doc.value,
      unit: doc.metadata.unit,
      timestamp: new Date(doc.timestamp).toISOString(),
      source: doc.metadata.source,
      isGenerated: doc.metadata.isGenerated,
      receivedAt: doc.receivedAt ? new Date(doc.receivedAt).toISOString() : undefined,
    }));

    return {
      ok: true,
      statusCode: 200,
      source: 'mongodb',
      readings,
    };
  } catch (err) {
    return {
      ok: true,
      statusCode: 200,
      source: 'in_memory',
      readings: queryInMemoryFallback(filters),
      error: `MongoDB query failed; returned in-memory fallback records (${err instanceof Error ? err.message : String(err)}).`,
    };
  }
}
