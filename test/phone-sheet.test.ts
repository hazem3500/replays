import { describe, expect, it } from 'vitest';

import { nearestStop, sheetStops, stageHeight, stepStop, withResistance } from '../src/client/lib/phone-sheet.ts';

const stops = { folded: 68, default: 336, raised: 560 };

describe('stageHeight', () => {
  it('caps a tall recording so the panel keeps its room', () => {
    expect(stageHeight(390, 390 / 844, 380)).toBe(380);
  });

  it('lets a wide recording be only as tall as it needs', () => {
    expect(stageHeight(390, 1440 / 900, 380)).toBeCloseTo(243.75);
  });
});

describe('sheetStops', () => {
  const base = { available: 800, chrome: 56, handle: 68, width: 390, screen: 844 };

  it('gives the panel what a landscape stage leaves at rest', () => {
    expect(sheetStops({ ...base, ratio: 1.6 }).default).toBe(500);
  });

  it('raises the panel by shrinking the stage to a small share of the screen', () => {
    const { raised, default: rest } = sheetStops({ ...base, ratio: 390 / 844 });
    expect(raised).toBeGreaterThan(rest);
    expect(base.available - base.chrome - raised).toBeCloseTo(135, 0);
  });

  it('never raises below the default when the recording is already short', () => {
    const { raised, default: rest } = sheetStops({ ...base, ratio: 4 });
    expect(raised).toBeGreaterThanOrEqual(rest);
  });

  it('does not stretch a wide recording even on a fast downward flick', () => {
    const wide = sheetStops({ ...base, ratio: 1.6 });
    expect(withResistance(100, wide)).toBe(wide.default);
    expect(nearestStop(wide.raised, -3000, wide)).toBe('default');
  });

  it('keeps the folded stop at the handle and tab row for portrait recordings', () => {
    expect(sheetStops({ ...base, ratio: 0.5 }).folded).toBe(68);
  });
});

describe('nearestStop', () => {
  it('settles on the closest stop when released at rest', () => {
    expect(nearestStop(400, 0, stops)).toBe('default');
  });

  it('carries a slow drift past the midpoint', () => {
    expect(nearestStop(430, 300, stops)).toBe('raised');
  });

  it('moves at least one stop for a flick, even a short one', () => {
    expect(nearestStop(350, 1200, stops)).toBe('raised');
  });

  it('flicks down from raised to default, not straight to folded, when the drag was short', () => {
    expect(nearestStop(540, -700, stops)).toBe('default');
  });

  it('lets a hard flick down from default fold the panel', () => {
    expect(nearestStop(330, -2500, stops)).toBe('folded');
  });
});

describe('withResistance', () => {
  it('follows the finger inside the range', () => {
    expect(withResistance(400, stops)).toBe(400);
  });

  it('gives way slowly past the raised end', () => {
    expect(withResistance(660, stops)).toBeCloseTo(590);
  });

  it('gives way slowly below the folded end', () => {
    expect(withResistance(28, stops)).toBeCloseTo(56);
  });
});

describe('stepStop', () => {
  it('steps up and down and stays at the ends', () => {
    expect([stepStop('default', 1), stepStop('default', -1), stepStop('raised', 1), stepStop('folded', -1)]).toEqual([
      'raised',
      'folded',
      'raised',
      'folded',
    ]);
  });
});
