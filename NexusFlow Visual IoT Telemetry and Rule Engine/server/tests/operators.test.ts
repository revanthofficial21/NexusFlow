import { from, lastValueFrom, of, toArray } from 'rxjs';
import { describe, expect, it } from 'vitest';
import type { StreamPacket } from '../../shared/types.ts';
import { averageOperator, validateAverageConfig } from '../operators/average.ts';
import {
  movingAverageOperator,
  validateMovingAverageConfig,
} from '../operators/movingAverage.ts';
import {
  evaluateThreshold,
  thresholdOperator,
  validateThresholdConfig,
} from '../operators/threshold.ts';

function makePacket(value: number, idx = 0): StreamPacket {
  return {
    packetId: `pkt-${idx}`,
    deviceId: 'sensor-temp-01',
    sensorType: 'temperature',
    unit: '°C',
    timestamp: new Date(1700000000000 + idx * 1000).toISOString(),
    source: 'generated',
    isGenerated: true,
    rawValue: value,
    value,
  };
}

describe('Moving Average RxJS Operator', () => {
  it('computes rolling averages accurately including initial partial windows', async () => {
    const inputs = [10, 20, 30, 40, 50].map((v, i) => makePacket(v, i));
    const outputs = await lastValueFrom(
      from(inputs).pipe(movingAverageOperator({ windowSize: 3 }), toArray())
    );

    expect(outputs.map((p) => p.value)).toEqual([10, 15, 20, 30, 40]);
    expect(outputs.map((p) => p.sampleCount)).toEqual([1, 2, 3, 3, 3]);
    expect(outputs[4].rawValue).toBe(50);
    expect(outputs[4].operator).toBe('movingAverage');
  });

  it('supports strict warmup mode waiting for N readings before emitting', async () => {
    const inputs = [10, 20, 30, 40].map((v, i) => makePacket(v, i));
    const outputs = await lastValueFrom(
      from(inputs).pipe(
        movingAverageOperator({ windowSize: 3, warmupMode: 'strict' }),
        toArray()
      )
    );
    expect(outputs.map((p) => p.value)).toEqual([20, 30]);
    expect(outputs.map((p) => p.sampleCount)).toEqual([3, 3]);
  });

  it('handles windowSize=1 as pass-through mean', async () => {
    const inputs = [12.5, 18.25, -4].map((v, i) => makePacket(v, i));
    const outputs = await lastValueFrom(
      from(inputs).pipe(movingAverageOperator({ windowSize: 1 }), toArray())
    );
    expect(outputs.map((p) => p.value)).toEqual([12.5, 18.25, -4]);
  });

  it('rejects invalid windowSize configurations', () => {
    expect(() => validateMovingAverageConfig({ windowSize: 0 })).toThrow();
    expect(() => validateMovingAverageConfig({ windowSize: -3 })).toThrow();
    expect(() => validateMovingAverageConfig({ windowSize: 2.5 })).toThrow();
    expect(() => validateMovingAverageConfig({ windowSize: 1001 })).toThrow();
    expect(() => validateMovingAverageConfig({})).toThrow();
  });

  it('errors cleanly when stream delivers non-finite numeric values', async () => {
    const badPacket = makePacket(Number.NaN, 1);
    await expect(
      lastValueFrom(of(badPacket).pipe(movingAverageOperator({ windowSize: 3 })))
    ).rejects.toThrow(/invalid numeric value/i);
  });
});

describe('Batch Average RxJS Operator', () => {
  it('computes tumbling batch averages for every N samples', async () => {
    const inputs = [10, 20, 30, 40, 50, 60].map((v, i) => makePacket(v, i));
    const outputs = await lastValueFrom(
      from(inputs).pipe(averageOperator({ sampleCount: 3 }), toArray())
    );

    expect(outputs.map((p) => p.value)).toEqual([20, 50]);
    expect(outputs.map((p) => p.sampleCount)).toEqual([3, 3]);
  });

  it('rejects invalid sampleCount configuration', () => {
    expect(() => validateAverageConfig({ sampleCount: 0 })).toThrow();
    expect(() => validateAverageConfig({ sampleCount: -1 })).toThrow();
  });
});

describe('Threshold RxJS Operator', () => {
  it('evaluates greater-than (gt) comparisons and boundary values accurately', async () => {
    const inputs = [29.9, 30, 30.1].map((v, i) => makePacket(v, i));
    const outputs = await lastValueFrom(
      from(inputs).pipe(
        thresholdOperator({ operator: 'gt', value: 30, label: 'High Temp' }),
        toArray()
      )
    );

    expect(outputs.map((p) => p.breached)).toEqual([false, false, true]);
    expect(outputs.map((p) => p.evaluationStatus)).toEqual(['OK', 'OK', 'BREACH']);
    expect(outputs[2].thresholdValue).toBe(30);
    expect(outputs[2].thresholdOperator).toBe('gt');
    expect(outputs[2].label).toBe('High Temp');
  });

  it('evaluates less-than (lt) comparisons and boundary values accurately', async () => {
    const inputs = [9.9, 10, 10.1].map((v, i) => makePacket(v, i));
    const outputs = await lastValueFrom(
      from(inputs).pipe(thresholdOperator({ operator: 'lt', value: 10 }), toArray())
    );

    expect(outputs.map((p) => p.breached)).toEqual([true, false, false]);
    expect(outputs.map((p) => p.evaluationStatus)).toEqual(['BREACH', 'OK', 'OK']);
  });

  it('evaluates gte, lte, and eq comparisons accurately', async () => {
    expect(evaluateThreshold(80, { operator: 'gte', value: 80 })).toBe(true);
    expect(evaluateThreshold(79.9, { operator: 'gte', value: 80 })).toBe(false);
    expect(evaluateThreshold(10, { operator: 'lte', value: 10 })).toBe(true);
    expect(evaluateThreshold(10.1, { operator: 'lte', value: 10 })).toBe(false);
    expect(evaluateThreshold(25, { operator: 'eq', value: 25 })).toBe(true);
    expect(evaluateThreshold(25.1, { operator: 'eq', value: 25 })).toBe(false);
  });

  it('validates configuration and rejects invalid operators or values', () => {
    expect(() => validateThresholdConfig({ operator: 'neq' as never, value: 10 })).toThrow();
    expect(() => validateThresholdConfig({ operator: 'gt', value: Number.NaN })).toThrow();
    expect(() => validateThresholdConfig({ operator: 'lt' })).toThrow();
    expect(() => evaluateThreshold(Number.POSITIVE_INFINITY, { operator: 'gt', value: 5 })).toThrow();
  });
});
