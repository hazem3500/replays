import type { ReplayStep } from '../../shared/replay.ts';
import { stepKey } from './diverge.ts';

export interface AlignInput {
  id: string;
  steps: readonly ReplayStep[];
  duration: number;
}

/** Where one recording's own time sits on the shared timeline. */
export interface TileTime {
  /** The recording's own time at the shared moment. */
  time: number;
  /** Its current segment already ended; it waits at the boundary for the slower runs. */
  holding: boolean;
}

/**
 * Shared time cut at the steps every run has in common. Between two such steps each run plays 1:1 from the first and
 * waits at the second until the slowest run gets there, so a matched step starts at the same shared moment everywhere.
 */
export interface Alignment {
  /** The shared timeline's length: the sum of each segment's longest side. */
  readonly total: number;
  /** Shared start of every segment, then `total`. */
  readonly boundaries: readonly number[];
  has(id: string): boolean;
  tileTime(id: string, shared: number): TileTime;
  /** The earliest shared moment a recording is at its own `time`; a step's time gives the moment it starts everywhere. */
  sharedTime(id: string, time: number): number;
}

interface Track {
  /** Own start of every segment, then the recording's end. */
  cuts: number[];
}

const unfolded = (steps: readonly ReplayStep[]) => steps.filter((step) => !step.folded);

/** Index pairs of the longest in-order run of equal keys. */
export function commonSequence(a: readonly string[], b: readonly string[]): Array<[number, number]> {
  const width = b.length + 1;
  const table = Array.from({ length: (a.length + 1) * width }, () => 0);
  const at = (i: number, j: number) => table[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1)
      table[i * width + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) pairs.push([i++, j++]);
    else if (at(i + 1, j) >= at(i, j + 1)) i += 1;
    else j += 1;
  }
  return pairs;
}

/** The first recording's steps that every other one also has, in order, with the matching step of each. */
function anchors(inputs: readonly AlignInput[]) {
  const [reference, ...others] = inputs.map((input) => unfolded(input.steps));
  if (!reference) return [];
  const referenceKeys = reference.map(stepKey);
  const matches = others.map((steps) => new Map(commonSequence(referenceKeys, steps.map(stepKey))));
  const rows: ReplayStep[][] = [];
  for (const [index, step] of reference.entries()) {
    const row = [step];
    for (const [position, match] of matches.entries()) {
      const found = match.get(index);
      const other = found === undefined ? undefined : others[position]?.[found];
      if (!other) break;
      row.push(other);
    }
    if (row.length === matches.length + 1) rows.push(row);
  }
  return rows;
}

function track(duration: number, column: number, rows: ReplayStep[][]): Track {
  let previous = 0;
  const cuts = [0];
  for (const steps of rows) {
    previous = Math.min(Math.max(steps[column]?.at ?? previous, previous), duration);
    cuts.push(previous);
  }
  cuts.push(Math.max(previous, duration));
  return { cuts };
}

/**
 * Aligns recordings by the steps they share. With no step in common (or fewer than two recordings) there is nothing
 * to line up and the result is undefined: callers keep playing every recording from shared zero.
 */
export function alignSteps(inputs: readonly AlignInput[]): Alignment | undefined {
  if (inputs.length < 2) return undefined;
  const rows = anchors(inputs);
  if (rows.length === 0) return undefined;
  const tracks = new Map(inputs.map((input, column) => [input.id, track(input.duration, column, rows)]));
  const segments = rows.length + 1;
  const boundaries = [0];
  for (let k = 0; k < segments; k += 1) {
    let longest = 0;
    for (const { cuts } of tracks.values()) longest = Math.max(longest, (cuts[k + 1] ?? 0) - (cuts[k] ?? 0));
    boundaries.push((boundaries[k] ?? 0) + longest);
  }
  const total = boundaries[segments] ?? 0;

  const segmentAt = (shared: number) => {
    for (let k = 0; k < segments; k += 1) if (shared < (boundaries[k + 1] ?? 0)) return k;
    return segments - 1;
  };

  return {
    total,
    boundaries,
    has: (id) => tracks.has(id),
    tileTime(id, shared) {
      const cuts = tracks.get(id)?.cuts;
      if (!cuts) return { time: shared, holding: false };
      if (shared >= total) return { time: cuts[segments] ?? 0, holding: false };
      const k = segmentAt(Math.max(0, shared));
      const local = Math.max(0, shared) - (boundaries[k] ?? 0);
      const start = cuts[k] ?? 0;
      const end = cuts[k + 1] ?? start;
      return local < end - start ? { time: start + local, holding: false } : { time: end, holding: true };
    },
    sharedTime(id, time) {
      const cuts = tracks.get(id)?.cuts;
      if (!cuts) return time;
      const own = Math.max(0, time);
      for (let k = 0; k < segments; k += 1) {
        const start = cuts[k] ?? 0;
        if (own >= start && own < (cuts[k + 1] ?? start)) return (boundaries[k] ?? 0) + (own - start);
      }
      return total;
    },
  };
}
