import type { OperatorFunction } from 'rxjs';
import { filter, map, scan } from 'rxjs';
import type { StreamPacket } from '../../shared/types.ts';

export interface MovingAverageConfig {
  windowSize: number;
  warmupMode?: 'partial' | 'strict';
}

export function validateMovingAverageConfig(config: unknown): MovingAverageConfig {
  if (!config || typeof config !== 'object') {
    throw new Error('MovingAverage requires a configuration object.');
  }
  const raw = config as Record<string, unknown>;
  const rawWindowSize = raw.windowSize;
  const windowSize =
    typeof rawWindowSize === 'number' ? rawWindowSize : Number(rawWindowSize);

  if (!Number.isFinite(windowSize) || !Number.isInteger(windowSize) || windowSize < 1) {
    throw new Error(
      `Invalid MovingAverage windowSize "${String(rawWindowSize)}": must be a positive integer >= 1.`
    );
  }
  if (windowSize > 1000) {
    throw new Error(
      `Invalid MovingAverage windowSize "${windowSize}": maximum supported window size is 1000.`
    );
  }

  const warmupMode = raw.warmupMode === 'strict' ? 'strict' : 'partial';

  return { windowSize, warmupMode };
}

interface RollingWindowState {
  window: number[];
  sum: number;
  latestPacket: StreamPacket | null;
}

export function movingAverageOperator(
  config: MovingAverageConfig
): OperatorFunction<StreamPacket, StreamPacket> {
  const { windowSize, warmupMode } = validateMovingAverageConfig(config);

  return (source$) =>
    source$.pipe(
      map((packet) => {
        if (!packet || typeof packet.value !== 'number' || !Number.isFinite(packet.value)) {
          throw new Error(
            `MovingAverage received invalid numeric value "${String(packet?.value)}" from device "${packet?.deviceId ?? 'unknown'}".`
          );
        }
        return packet;
      }),
      scan<StreamPacket, RollingWindowState>(
        (acc, packet) => {
          const nextWindow = [...acc.window, packet.value];
          let nextSum = acc.sum + packet.value;
          if (nextWindow.length > windowSize) {
            const removed = nextWindow.shift()!;
            nextSum -= removed;
          }
          return {
            window: nextWindow,
            sum: nextSum,
            latestPacket: packet,
          };
        },
        { window: [], sum: 0, latestPacket: null }
      ),
      filter((state) => {
        if (warmupMode === 'strict') {
          return state.window.length >= windowSize;
        }
        return state.window.length > 0;
      }),
      map((state) => {
        const packet = state.latestPacket!;
        const avg = state.sum / state.window.length;
        const rounded = Math.round(avg * 10000) / 10000;
        return {
          ...packet,
          value: rounded,
          operator: 'movingAverage',
          windowSize,
          sampleCount: state.window.length,
        };
      })
    );
}
