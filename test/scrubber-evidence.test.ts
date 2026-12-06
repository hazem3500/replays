import { describe, expect, it } from 'vitest';

import { binCount, errorHeat, evidenceText, networkLoad, sparklinePath } from '../src/client/viewer/scrubber/evidence.ts';

describe('binCount', () => {
  it('scales with width inside its bounds', () => {
    expect(binCount(10)).toBe(8);
    expect(binCount(500)).toBe(60);
    expect(binCount(5000)).toBe(120);
  });
});

describe('errorHeat', () => {
  it('is all zeros without errors', () => {
    expect(errorHeat([], 10_000, 10)).toEqual(Array.from({ length: 10 }, () => 0));
  });

  it('peaks at the busiest bin and warms its neighbours', () => {
    const heat = errorHeat([5_100, 5_200, 1_000], 10_000, 10);
    expect(heat[5]).toBe(1);
    expect(heat[1]).toBeCloseTo(0.5);
    expect(heat[4]).toBeGreaterThan(0);
    expect(heat[8]).toBe(0);
  });

  it('clamps errors past the end into the last bin', () => {
    expect(errorHeat([12_000], 10_000, 4)[3]).toBe(1);
  });
});

describe('networkLoad', () => {
  it('spans each request across the bins it touches and counts failures', () => {
    const { load, failed } = networkLoad(
      [
        { at: 0, duration: 2_500, status: 200, statusText: 'OK' },
        { at: 9_000, duration: 100, status: 500, statusText: 'Server Error' },
      ],
      10_000,
      10,
    );
    expect(load.slice(0, 4)).toEqual([1, 1, 1, 0]);
    expect(load[9]).toBe(1);
    expect(failed[9]).toBe(1);
    expect(failed[0]).toBe(0);
  });
});

describe('sparklinePath', () => {
  it('draws nothing for empty or silent input', () => {
    expect(sparklinePath([], 100, 10)).toBe('');
    expect(sparklinePath([0, 0], 100, 10)).toBe('');
  });

  it('closes a filled step path scaled to the peak', () => {
    expect(sparklinePath([1, 2], 100, 10)).toBe('M0 10 L0 5 L50 5 L50 0 L100 0 L100 10 Z');
  });
});

describe('evidenceText', () => {
  it('counts what the band draws, in words', () => {
    expect([evidenceText(0, 0), evidenceText(1, 0), evidenceText(2, 1)]).toEqual([
      'No errors or failed requests in this run',
      '1 error and 0 failed requests in this run',
      '2 errors and 1 failed request in this run',
    ]);
  });
});
