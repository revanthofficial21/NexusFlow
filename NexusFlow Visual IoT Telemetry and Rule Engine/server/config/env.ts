import dotenv from 'dotenv';

dotenv.config();

export interface ServerEnvConfig {
  port: number;
  mongodbUri: string;
  mongodbDbName: string;
  timeseriesCollection: string;
  nodeEnv: string;
}

export function getEnvConfig(): ServerEnvConfig {
  const parsedPort = Number(process.env.PORT ?? '3000');
  return {
    port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000,
    mongodbUri: (process.env.MONGODB_URI ?? '').trim(),
    mongodbDbName: (process.env.MONGODB_DB_NAME ?? 'nexusflow').trim() || 'nexusflow',
    timeseriesCollection:
      (process.env.MONGODB_TIMESERIES_COLLECTION ?? 'telemetry_readings').trim() ||
      'telemetry_readings',
    nodeEnv: process.env.NODE_ENV ?? 'development',
  };
}
