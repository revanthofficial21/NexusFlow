import type { Server as SocketIOServer } from 'socket.io';
import type {
  GeneratorConfig,
  GeneratorStatus,
  SensorType,
  TelemetryReading,
} from '../../shared/types.ts';
import { ingestTelemetryReading } from './telemetryService.ts';

const DEFAULT_CONFIG: GeneratorConfig = {
  deviceId: 'sensor-temp-01',
  sensorType: 'temperature',
  unit: '°C',
  intervalMs: 1000,
  baseValue: 26,
  variance: 4.5,
  spikeProbability: 0.2,
  spikeDelta: 10,
};

const UNIT_BY_SENSOR: Record<SensorType, string> = {
  temperature: '°C',
  humidity: '%',
  pressure: 'kPa',
  vibration: 'mm/s',
};

class SensorGeneratorService {
  private io: SocketIOServer | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private tickIndex = 0;
  private status: GeneratorStatus = {
    running: false,
    config: { ...DEFAULT_CONFIG },
    startedAt: null,
    generatedCount: 0,
    storedInDbCount: 0,
    storedInMemoryCount: 0,
    pipelineForwardedCount: 0,
    failedCount: 0,
    lastReading: null,
    lastError: null,
  };

  attachSocketServer(io: SocketIOServer): void {
    this.io = io;
  }

  getStatus(): GeneratorStatus {
    return {
      ...this.status,
      config: { ...this.status.config },
    };
  }

  private broadcast(): void {
    this.io?.emit('generator:status', this.getStatus());
  }

  private generateReading(): TelemetryReading {
    const cfg = this.status.config;
    this.tickIndex += 1;

    const wave = Math.sin(this.tickIndex * 0.35) * (cfg.variance * 0.6);
    const jitter = (Math.random() - 0.5) * cfg.variance;
    const isSpike = Math.random() < cfg.spikeProbability;
    const spike = isSpike ? cfg.spikeDelta : 0;
    const rawValue = cfg.baseValue + wave + jitter + spike;
    const value = Math.round(rawValue * 100) / 100;

    return {
      deviceId: cfg.deviceId,
      sensorType: cfg.sensorType,
      value,
      unit: cfg.unit || UNIT_BY_SENSOR[cfg.sensorType],
      timestamp: new Date().toISOString(),
      source: 'generated',
      isGenerated: true,
    };
  }

  private async emitOnce(): Promise<void> {
    const reading = this.generateReading();
    this.status.generatedCount += 1;
    this.status.lastReading = reading;

    try {
      const outcome = await ingestTelemetryReading(reading, {
        forwardToPipeline: true,
      });

      if (outcome.pipelineForwarded) {
        this.status.pipelineForwardedCount += 1;
      }

      if (outcome.storedInDb) {
        this.status.storedInDbCount += 1;
        this.status.lastError = null;
      } else if (outcome.storedInMemory) {
        this.status.storedInMemoryCount += 1;
        this.status.lastError = null;
      } else {
        this.status.failedCount += 1;
        this.status.lastError =
          outcome.error ?? 'Telemetry could not be stored.';
      }
    } catch (err) {
      this.status.failedCount += 1;
      this.status.lastError = err instanceof Error ? err.message : String(err);
    }

    this.broadcast();
  }

  start(partialConfig: Partial<GeneratorConfig> = {}): GeneratorStatus {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    const sensorType = partialConfig.sensorType ?? this.status.config.sensorType;
    const intervalMs = Math.max(
      100,
      Math.min(Number(partialConfig.intervalMs ?? this.status.config.intervalMs) || 1000, 60000)
    );

    const nextConfig: GeneratorConfig = {
      deviceId: (partialConfig.deviceId ?? this.status.config.deviceId).trim() || 'sensor-temp-01',
      sensorType,
      unit: (partialConfig.unit ?? UNIT_BY_SENSOR[sensorType]).trim(),
      intervalMs,
      baseValue: Number.isFinite(Number(partialConfig.baseValue))
        ? Number(partialConfig.baseValue)
        : this.status.config.baseValue,
      variance: Number.isFinite(Number(partialConfig.variance))
        ? Math.max(0, Number(partialConfig.variance))
        : this.status.config.variance,
      spikeProbability: Number.isFinite(Number(partialConfig.spikeProbability))
        ? Math.max(0, Math.min(1, Number(partialConfig.spikeProbability)))
        : this.status.config.spikeProbability,
      spikeDelta: Number.isFinite(Number(partialConfig.spikeDelta))
        ? Number(partialConfig.spikeDelta)
        : this.status.config.spikeDelta,
    };

    this.status = {
      running: true,
      config: nextConfig,
      startedAt: new Date().toISOString(),
      generatedCount: 0,
      storedInDbCount: 0,
      storedInMemoryCount: 0,
      pipelineForwardedCount: 0,
      failedCount: 0,
      lastReading: null,
      lastError: null,
    };

    this.broadcast();
    void this.emitOnce();
    this.timer = setInterval(() => {
      void this.emitOnce();
    }, nextConfig.intervalMs);

    return this.getStatus();
  }

  stop(): GeneratorStatus {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.status = {
      ...this.status,
      running: false,
    };
    this.broadcast();
    return this.getStatus();
  }
}

export const sensorGeneratorService = new SensorGeneratorService();
