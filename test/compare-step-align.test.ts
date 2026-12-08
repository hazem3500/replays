import { describe, expect, it } from 'vitest';

import type { ReplayStep } from '../src/shared/replay.ts';
import { SharedClock } from '../src/client/compare/clock.ts';
import { alignSteps } from '../src/client/compare/step-align.ts';

const step = (at: number, label: string, extra: Partial<ReplayStep> = {}): ReplayStep => ({ at, kind: 'click', label, ...extra });

const fast = { id: 'fast', duration: 5000, steps: [step(0, 'Open cart'), step(2000, 'Apply coupon'), step(2500, 'Pay')] };
const slow = { id: 'slow', duration: 9000, steps: [step(0, 'Open cart'), step(4000, 'Apply coupon'), step(5000, 'Pay')] };

describe('alignSteps', () => {
  it('starts every matched step at one shared moment', () => {
    const alignment = alignSteps([fast, slow]);
    expect(alignment).toBeDefined();
    for (const [index, label] of ['Open cart', 'Apply coupon', 'Pay'].entries()) {
      const starts = [fast, slow].map((run) => alignment?.sharedTime(run.id, run.steps[index]?.at ?? -1));
      expect({ label, at: starts[0] }).toEqual({ label, at: starts[1] });
    }
  });

  it('holds the faster run at a boundary until the slower run gets there', () => {
    const alignment = alignSteps([fast, slow]);
    expect(alignment?.tileTime('fast', 1000)).toEqual({ time: 1000, holding: false });
    expect(alignment?.tileTime('fast', 3000)).toEqual({ time: 2000, holding: true });
    expect(alignment?.tileTime('slow', 3000)).toEqual({ time: 3000, holding: false });
    expect(alignment?.tileTime('fast', 4000)).toEqual({ time: 2000, holding: false });
  });

  it('sizes each stretch by its slowest side and ends the timeline when the slowest run ends', () => {
    const alignment = alignSteps([fast, slow]);
    expect(alignment?.total).toBe(9000);
    expect(alignment?.tileTime('fast', alignment.total)).toEqual({ time: 5000, holding: false });
    expect(alignment?.tileTime('slow', alignment.total)).toEqual({ time: 9000, holding: false });
  });

  it('turns a run’s own time back into the shared moment, in the first stretch that holds it', () => {
    const alignment = alignSteps([fast, slow]);
    expect(alignment?.sharedTime('fast', 1500)).toBe(1500);
    expect(alignment?.sharedTime('fast', 2000)).toBe(4000);
    expect(alignment?.sharedTime('slow', 4500)).toBe(4500);
  });

  it('matches steps by kind and label with run-specific values taken out, in order, skipping folded steps', () => {
    const a = {
      id: 'a',
      duration: 4000,
      steps: [step(0, 'Type "ann@a.com"', { kind: 'input' }), step(500, 'Navigate', { folded: true }), step(2000, 'Submit')],
    };
    const b = {
      id: 'b',
      duration: 6000,
      steps: [step(0, 'Type "bob@b.com"', { kind: 'input' }), step(3000, 'Extra step'), step(4500, 'Submit')],
    };
    const alignment = alignSteps([a, b]);
    expect(alignment?.sharedTime('a', 2000)).toBe(alignment?.sharedTime('b', 4500));
  });

  it('only anchors on steps every run has', () => {
    const third = { id: 'third', duration: 3000, steps: [step(0, 'Open cart'), step(1000, 'Pay')] };
    const alignment = alignSteps([fast, slow, third]);
    expect(alignment?.sharedTime('fast', 2500)).toBe(alignment?.sharedTime('third', 1000));
    expect(alignment?.boundaries).toHaveLength(4);
  });

  it('falls back to plain time sync when nothing matches or there is one run', () => {
    const other = { id: 'other', duration: 3000, steps: [step(0, 'Something else')] };
    expect(alignSteps([fast, other])).toBeUndefined();
    expect(alignSteps([fast])).toBeUndefined();
  });
});

function frames() {
  let now = 0;
  let next = 1;
  const pending = new Map<number, () => void>();
  return {
    clock: {
      now: () => now,
      request: (callback: () => void) => (pending.set(next, callback), next++),
      cancel: (handle: number) => void pending.delete(handle),
    },
    advance(ms: number) {
      now += ms;
      const due = [...pending.values()];
      pending.clear();
      for (const callback of due) callback();
    },
  };
}

function player(duration: number) {
  return {
    duration,
    time: 0,
    status: 'paused' as 'paused' | 'playing' | 'ended',
    getTime() {
      return this.time;
    },
    getState() {
      return { status: this.status };
    },
    play() {
      this.status = 'playing';
    },
    pause() {
      this.status = 'paused';
    },
    seek(time: number) {
      this.time = time;
    },
    setSpeed() {},
    setSkipInactive() {},
    beginScrub() {},
    endScrub() {},
  };
}

function alignedClock() {
  const loop = frames();
  const clock = new SharedClock(loop.clock);
  const players = { fast: player(fast.duration), slow: player(slow.duration) };
  for (const [id, each] of Object.entries(players)) {
    clock.add(id, each);
    clock.setFidelity(id, 'live');
  }
  clock.setAlignment(alignSteps([fast, slow]));
  return { loop, clock, players };
}

describe('SharedClock with aligned steps', () => {
  it('runs on the aligned timeline’s length', () => {
    const { clock } = alignedClock();
    expect(clock.getSnapshot().duration).toBe(alignSteps([fast, slow])?.total);
  });

  it('pauses the faster run at its boundary and starts it again with the slower one', () => {
    const { loop, clock, players } = alignedClock();
    clock.play();
    loop.advance(3000);
    expect(players.fast.status).toBe('paused');
    expect(players.fast.time).toBe(2000);
    expect(players.slow.status).toBe('playing');
    loop.advance(1000);
    expect(players.fast.status).toBe('playing');
    expect(players.fast.time).toBe(2000);
  });

  it('seeks every run to its own place for one shared moment', () => {
    const { clock, players } = alignedClock();
    clock.seek(3000);
    expect(players.fast.time).toBe(2000);
    expect(players.slow.time).toBe(3000);
    expect(clock.ownTime('slow')).toBe(3000);
  });

  it('puts a run alone on its own timeline in Single', () => {
    const { clock } = alignedClock();
    clock.setScope('fast');
    expect(clock.getSnapshot().duration).toBe(5000);
    clock.seek(3000);
    expect(clock.ownTime('fast')).toBe(3000);
  });
});
