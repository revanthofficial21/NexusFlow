import type { OperatorFunction } from 'rxjs';
import { bufferCount, filter, map } from 'rxjs';
import type { StreamPacket } from '../../shared/types.ts';

export interface AverageConfig {
  sampleCount: number;
}

export function validateAverageConfig(config: unknown): AverageConfig {
  if (!config || typeof config !== 'object') {
    throw new Error('Average operator requires a configuration object.');
  }
  const rawCount = (config as Record<string, unknown>).sampleCount;
  const sampleCount = typeof rawCount === 'number' ? rawCount : Number(rawCount);

  if (!Number.isFinite(sampleCount) || !Number.isInteger(sampleCount) || sampleCount < 1) {
    throw new Error(
      `Invalid Average sampleCount "${String(rawCount)}": must be a positive integer >= 1.`
    );
  }
  if (sampleCount > 1000) {
    throw new Error(
      `Invalid Average sampleCount "${sampleCount}": maximum supported sample count is 1000.`
    );
  }

  return { sampleCount };
}

export function averageOperator(
  config: AverageConfig
): OperatorFunction<StreamPacket, StreamPacket> {
  const { sampleCount } = validateAverageConfig(config);

  return (source$) =>
    source$.pipe(
      map((packet) => {
        if (!packet || typeof packet.value !== 'number' || !Number.isFinite(packet.value)) {
          throw new Error(
            `Average received invalid numeric value "${String(packet?.value)}".`
          );
        }
        return packet;
      }),
      bufferCount(sampleCount),
      filter((batch) => batch.length > 0),
      map((batch) => {
        const sum = batch.reduce((acc, item) => acc + item.value, 0);
        const mean = Math.round((sum / batch.length) * 10000) / 10000;
        const last = batch[batch.length - 1];
        return {
          ...last,
          value: mean,
          operator: 'average',
          sampleCount: batch.length,
        };
      })
    );
}
