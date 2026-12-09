import mongoose from 'mongoose';
import { getEnvConfig } from '../config/env.ts';

export interface TelemetryDocument {
  timestamp: Date;
  metadata: {
    deviceId: string;
    sensorType: 'temperature' | 'humidity' | 'pressure' | 'vibration';
    unit: string;
    source: 'physical' | 'generated' | 'benchmark';
    isGenerated: boolean;
  };
  value: number;
  receivedAt: Date;
}

const telemetrySchema = new mongoose.Schema<TelemetryDocument>(
  {
    timestamp: {
      type: Date,
      required: true,
    },
    metadata: {
      deviceId: { type: String, required: true, trim: true },
      sensorType: {
        type: String,
        required: true,
        enum: ['temperature', 'humidity', 'pressure', 'vibration'],
      },
      unit: { type: String, required: true, trim: true },
      source: {
        type: String,
        required: true,
        enum: ['physical', 'generated', 'benchmark'],
        default: 'physical',
      },
      isGenerated: { type: Boolean, required: true, default: false },
    },
    value: {
      type: Number,
      required: true,
    },
    receivedAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
  },
  {
    versionKey: false,
    autoCreate: false,
    timeseries: {
      timeField: 'timestamp',
      metaField: 'metadata',
      granularity: 'seconds',
    },
  }
);

export function getTelemetryModel(): mongoose.Model<TelemetryDocument> {
  const collectionName = getEnvConfig().timeseriesCollection;
  if (mongoose.models.TelemetryReading) {
    return mongoose.models.TelemetryReading as mongoose.Model<TelemetryDocument>;
  }
  return mongoose.model<TelemetryDocument>(
    'TelemetryReading',
    telemetrySchema,
    collectionName
  );
}
