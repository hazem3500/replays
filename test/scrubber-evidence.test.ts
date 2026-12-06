import { describe, expect, it } from 'vitest';

import { binCount, errorTicks, evidenceText, histogramBars, networkLoad } from '../src/client/viewer/scrubber/evidence.ts';

describe('binCount', () => {
  it('scales with width inside its bounds', () => {
    expect(binCount(10)).toBe(8);
    expect(binCount(500)).toBe(60);
    expect(binCount(5000)).toBe(120);
  });
});

describe('errorTicks', () => {
  it('puts each error at its own time and merges a close burst', () => {
    expect(errorTicks([5_000, 1_000, 5_020], 10_000, 1000)).toEqual([
      { x: 100, count: 1 },
      { x: 500, count: 2 },
    ]);
  });

  it('clamps errors past the end to the track', () => {
    expect(errorTicks([12_000], 10_000, 200)).toEqual([{ x: 200, count: 1 }]);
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

describe('histogramBars', () => {
  it('draws nothing for empty or silent input', () => {
    expect(histogramBars([], [], 100, 8)).toEqual([]);
    expect(histogramBars([0, 0], [0, 0], 100, 8)).toEqual([]);
  });

  it('scales by the square root of the peak and paints failures on top', () => {
    expect(histogramBars([1, 4, 0], [0, 1, 0], 30, 8)).toEqual([
      { x: 0, width: 9, height: 4, failedHeight: 0 },
      { x: 10, width: 9, height: 8, failedHeight: 2 },
    ]);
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
