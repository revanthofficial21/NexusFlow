import mongoose from 'mongoose';
import type { DatabaseStatus } from '../../shared/types.ts';
import { getEnvConfig } from './env.ts';

let statusState: DatabaseStatus = {
  state: 'not_configured',
  configured: false,
  dbName: null,
  collectionName: getEnvConfig().timeseriesCollection,
  isTimeSeries: false,
  lastError: null,
};

const listeners = new Set<(status: DatabaseStatus) => void>();

function notifyListeners(): void {
  const snapshot = getDatabaseStatus();
  for (const listener of listeners) {
    listener(snapshot);
  }
}

export function onDatabaseStatusChange(
  listener: (status: DatabaseStatus) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDatabaseStatus(): DatabaseStatus {
  return { ...statusState };
}

export async function ensureTimeSeriesCollection(
  db: mongoose.mongo.Db,
  collectionName: string
): Promise<boolean> {
  const existing = await db.listCollections({ name: collectionName }).toArray();

  let isTimeSeries = false;
  if (existing.length === 0) {
    await db.createCollection(collectionName, {
      timeseries: {
        timeField: 'timestamp',
        metaField: 'metadata',
        granularity: 'seconds',
      },
    });
    isTimeSeries = true;
  } else {
    const info = existing[0] as { type?: string; options?: { timeseries?: unknown } };
    isTimeSeries = info.type === 'timeseries' || Boolean(info.options?.timeseries);
  }

  const collection = db.collection(collectionName);
  await collection.createIndex({ 'metadata.deviceId': 1, timestamp: -1 });
  await collection.createIndex({
    'metadata.sensorType': 1,
    'metadata.isGenerated': 1,
    timestamp: -1,
  });

  return isTimeSeries;
}

export async function connectDatabase(overrideUri?: string): Promise<DatabaseStatus> {
  const env = getEnvConfig();
  const uri = (overrideUri ?? env.mongodbUri).trim();

  statusState = {
    state: uri ? 'disconnected' : 'not_configured',
    configured: Boolean(uri),
    dbName: null,
    collectionName: env.timeseriesCollection,
    isTimeSeries: false,
    lastError: null,
  };

  if (!uri) {
    notifyListeners();
    return getDatabaseStatus();
  }

  statusState.state = 'connecting';
  notifyListeners();

  mongoose.connection.removeAllListeners('disconnected');
  mongoose.connection.removeAllListeners('error');
  mongoose.connection.removeAllListeners('reconnected');

  mongoose.connection.on('disconnected', () => {
    statusState = {
      ...statusState,
      state: 'disconnected',
      isTimeSeries: false,
    };
    notifyListeners();
  });

  mongoose.connection.on('error', (err) => {
    statusState = {
      ...statusState,
      state: 'error',
      lastError: err instanceof Error ? err.message : String(err),
    };
    notifyListeners();
  });

  mongoose.connection.on('reconnected', () => {
    statusState = {
      ...statusState,
      state: 'connected',
      lastError: null,
    };
    notifyListeners();
  });

  try {
    await mongoose.connect(uri, {
      dbName: env.mongodbDbName,
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
    });

    const db = mongoose.connection.db;
    if (!db) {
      throw new Error('MongoDB connection established without a database handle.');
    }

    const isTimeSeries = await ensureTimeSeriesCollection(db, env.timeseriesCollection);

    statusState = {
      state: 'connected',
      configured: true,
      dbName: db.databaseName,
      collectionName: env.timeseriesCollection,
      isTimeSeries,
      lastError: null,
    };
    notifyListeners();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    statusState = {
      state: 'error',
      configured: true,
      dbName: null,
      collectionName: env.timeseriesCollection,
      isTimeSeries: false,
      lastError: message,
    };
    notifyListeners();
  }

  return getDatabaseStatus();
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  statusState = {
    ...statusState,
    state: 'disconnected',
    isTimeSeries: false,
  };
  notifyListeners();
}
