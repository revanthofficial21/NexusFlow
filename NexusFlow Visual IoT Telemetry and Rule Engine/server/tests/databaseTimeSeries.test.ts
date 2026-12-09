import type mongoose from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import {
  connectDatabase,
  ensureTimeSeriesCollection,
} from '../config/database.ts';

describe('MongoDB Time-Series Configuration & Local Mode Handling', () => {
  it('reports not_configured with no misleading error when MONGODB_URI is empty', async () => {
    const status = await connectDatabase('');
    expect(status.configured).toBe(false);
    expect(status.state).toBe('not_configured');
    expect(status.isTimeSeries).toBe(false);
    expect(status.lastError).toBeNull();
  });

  it('reports error state when an explicit MongoDB URI is unreachable', async () => {
    const status = await connectDatabase('mongodb://127.0.0.1:27999/nexusflow_unreachable');
    expect(status.configured).toBe(true);
    expect(status.state).toBe('error');
    expect(status.lastError).toBeTruthy();
  });

  it('configures MongoDB Time-Series collection options and compound indexes', async () => {
    const createIndexMock = vi.fn().mockResolvedValue('index_created');
    const createCollectionMock = vi.fn().mockResolvedValue({});
    const mockDb = {
      listCollections: vi.fn().mockReturnValue({
        toArray: vi.fn().mockResolvedValue([]),
      }),
      createCollection: createCollectionMock,
      collection: vi.fn().mockReturnValue({
        createIndex: createIndexMock,
      }),
    } as unknown as mongoose.mongo.Db;

    const isTimeSeries = await ensureTimeSeriesCollection(mockDb, 'telemetry_readings');

    expect(isTimeSeries).toBe(true);
    expect(createCollectionMock).toHaveBeenCalledWith('telemetry_readings', {
      timeseries: {
        timeField: 'timestamp',
        metaField: 'metadata',
        granularity: 'seconds',
      },
    });
    expect(createIndexMock).toHaveBeenCalledWith({ 'metadata.deviceId': 1, timestamp: -1 });
    expect(createIndexMock).toHaveBeenCalledWith({
      'metadata.sensorType': 1,
      'metadata.isGenerated': 1,
      timestamp: -1,
    });
  });
});
