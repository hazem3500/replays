import { describe, expect, it } from 'vitest';

import {
  chapterTarget,
  clampTime,
  clusterMarkers,
  countAtOrBefore,
  fillViewport,
  fitViewport,
  positionText,
  seekText,
  sortByAt,
} from '../src/client/timeline.ts';
import { formatClock, formatClockPrecise } from '../src/shared/replay.ts';

describe('time formatting', () => {
  it('formats one clock style everywhere', () => {
    expect(formatClock(0)).toBe('0:00.0');
    expect(formatClock(2600)).toBe('0:02.6');
    expect(formatClock(61_050)).toBe('1:01.1');
    expect(formatClock(59_960)).toBe('1:00.0');
    expect(formatClock(-5)).toBe('0:00.0');
  });

  it('describes the scrubber position for assistive tech', () => {
    expect(positionText(2600, 3174)).toBe('0:02.6 of 0:03.2');
  });

  it('clamps seeks to the replay span', () => {
    expect(clampTime(-10, 1000)).toBe(0);
    expect(clampTime(1500, 1000)).toBe(1000);
    expect(clampTime(Number.NaN, 1000)).toBe(0);
  });
});

describe('formatClockPrecise', () => {
  it('keeps the milliseconds that tell close events apart', () => {
    expect(formatClockPrecise(12)).toBe('0:00.012');
    expect(formatClockPrecise(7_305.4)).toBe('0:07.305');
    expect(formatClockPrecise(61_050)).toBe('1:01.050');
    expect(formatClockPrecise(-5)).toBe('0:00.000');
  });
});

describe('fillViewport', () => {
  it('fills the tile width and crops a tall page at the bottom, within the crop limit', () => {
    expect(fillViewport({ width: 720, height: 400 }, { width: 1440, height: 900 })).toEqual({ scale: 0.5, x: 0, y: 0 });
    const capped = fillViewport({ width: 720, height: 200 }, { width: 1440, height: 900 }, 0.3);
    expect(capped.scale).toBeCloseTo(200 / 630);
    expect(capped.y).toBe(0);
    expect(capped.x).toBeGreaterThan(0);
  });

  it('centres a short page in a tall tile', () => {
    expect(fillViewport({ width: 720, height: 900 }, { width: 1440, height: 900 })).toEqual({ scale: 0.5, x: 0, y: 225 });
  });
});

describe('fitViewport', () => {
  it('fits by width and centres vertically', () => {
    expect(fitViewport({ width: 720, height: 900 }, { width: 1440, height: 900 })).toEqual({ scale: 0.5, x: 0, y: 225 });
  });

  it('fits by height and centres horizontally, honouring padding', () => {
    const fit = fitViewport({ width: 1200, height: 470 }, { width: 1440, height: 900 }, 10);
    expect(fit.scale).toBeCloseTo(0.5);
    expect(fit.x).toBe(240);
    expect(fit.y).toBe(10);
  });

  it('returns a zero scale for empty boxes or viewports', () => {
    expect(fitViewport({ width: 0, height: 400 }, { width: 1440, height: 900 }).scale).toBe(0);
    expect(fitViewport({ width: 400, height: 400 }, { width: 0, height: 900 }).scale).toBe(0);
  });
});

describe('track windows', () => {
  it('counts entries at or before the playhead with a binary search', () => {
    const ats = [0, 0, 10, 20, 20, 30];
    expect(countAtOrBefore(ats, -1)).toBe(0);
    expect(countAtOrBefore(ats, 0)).toBe(2);
    expect(countAtOrBefore(ats, 19)).toBe(3);
    expect(countAtOrBefore(ats, 20)).toBe(5);
    expect(countAtOrBefore(ats, Number.POSITIVE_INFINITY)).toBe(6);
    expect(countAtOrBefore([], 5)).toBe(0);
  });

  it('sorts tracks by time without reordering ties', () => {
    const track = sortByAt([
      { at: 20, id: 'c' },
      { at: 5, id: 'a' },
      { at: 20, id: 'd' },
      { at: 5, id: 'b' },
    ]);
    expect(track.entries.map((entry) => entry.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(track.ats).toEqual([5, 5, 20, 20]);
  });
});

describe('clusterMarkers', () => {
  it('merges markers closer than the minimum gap and keeps distant ones apart', () => {
    // 1000 ms on a 100 px track: 10 ms per px.
    expect(clusterMarkers([0, 50, 300, 1000], 1000, 100, 14)).toEqual([
      { at: 0, indices: [0, 1] },
      { at: 300, indices: [2] },
      { at: 1000, indices: [3] },
    ]);
  });

  it('measures the gap from the first marker of a cluster, so long runs split', () => {
    expect(clusterMarkers([0, 100, 200], 1000, 100, 14).map((cluster) => cluster.indices)).toEqual([[0, 1], [2]]);
  });

  it('never merges before the track has been measured', () => {
    expect(clusterMarkers([0, 0, 0], 1000, 0, 14)).toHaveLength(3);
  });
});

describe('seekText', () => {
  const steps = [
    { at: 1000, label: 'Open the cart' },
    { at: 5600, label: 'Type the email' },
    { at: 9000, label: '  ' },
  ];

  it('names the step the playhead has reached, as step N of M', () => {
    expect(seekText(steps, 5600, 12_000)).toBe('Step 2 of 3, Type the email, 0:05.6 of 0:12.0');
  });

  it('leaves out a blank label', () => {
    expect(seekText(steps, 9500, 12_000)).toBe('Step 3 of 3, 0:09.5 of 0:12.0');
  });

  it('gives only the time before the first step or with no steps', () => {
    expect(seekText(steps, 400, 12_000)).toBe('0:00.4 of 0:12.0');
    expect(seekText([], 400, 12_000)).toBe('0:00.4 of 0:12.0');
  });

  it('says error on the step where the run broke', () => {
    expect(seekText(steps, 6100, 12_000, 7000)).toBe('Step 2 of 3, Type the email, 0:06.1 of 0:12.0, error');
    expect(seekText(steps, 1200, 12_000, 7000)).toBe('Step 1 of 3, Open the cart, 0:01.2 of 0:12.0');
  });
});

describe('chapterTarget', () => {
  const starts = [0, 4000, 9000];
  it('moves forward to the next chapter start, and stops after the last', () => {
    expect(chapterTarget(starts, 0, 1)).toBe(4000);
    expect(chapterTarget(starts, 4000, 1)).toBe(9000);
    expect(chapterTarget(starts, 9500, 1)).toBeUndefined();
  });
  it('restarts a chapter you are well into before going to the one before', () => {
    expect(chapterTarget(starts, 6000, -1)).toBe(4000);
    expect(chapterTarget(starts, 4200, -1)).toBe(0);
    expect(chapterTarget(starts, 100, -1)).toBeUndefined();
  });
});
