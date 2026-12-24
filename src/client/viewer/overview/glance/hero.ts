import { countAtOrBefore } from '../../../timeline.ts';
import type { LiveCell, MetricRow } from './metrics.ts';

/** Requests that land together: one mark on the time axis, counted one by one as the playhead crosses it. */
export interface Burst {
  /** The recording's own clock. */
  from: number;
  to: number;
  count: number;
}

/** Events closer together than this share a mark: a hundredth of the axis, and never less than a second. */
export const burstGap = (span: number) => Math.max(1000, span / 100);

/** Ascending `times` grouped into bursts: a new one starts wherever the gap to the event before is more than `gap`. */
export function bursts(times: readonly number[], gap: number): Burst[] {
  const out: Burst[] = [];
  for (const time of times) {
    const last = out.at(-1);
    if (last && time - last.to <= gap) {
      last.to = time;
      last.count += 1;
    } else out.push({ from: time, to: time, count: 1 });
  }
  return out;
}

export type LanePhase = 'before' | 'waiting' | 'landing' | 'done' | 'none';

export interface LaneState {
  /** Counted rows the playhead has reached; never more than are in the recording. */
  count: number;
  phase: LanePhase;
  /** The burst still ahead of the playhead, or the one being crossed. */
  next?: Burst | undefined;
}

/**
 * Where one recording stands at `now` on its own clock. `before` its counting starts, `waiting` for a burst still
 * ahead, `landing` inside one, `done` once every counted row is behind the playhead, `none` when it has nothing to count.
 */
export function laneState(cell: Pick<LiveCell, 'times' | 'from'>, marks: readonly Burst[], now: number): LaneState {
  const count = countAtOrBefore(cell.times, now);
  if (now < (cell.from ?? 0)) return { count, phase: 'before', next: marks[0] };
  if (cell.times.length === 0) return { count, phase: 'none' };
  if (count === cell.times.length) return { count, phase: 'done' };
  const next = marks.find((mark) => mark.to > now);
  return { count, phase: next && next.from <= now ? 'landing' : 'waiting', next };
}

/** How much of a burst the playhead has reached, 0 to its count. */
export const reachedIn = (cell: Pick<LiveCell, 'times'>, mark: Burst, now: number) =>
  Math.max(0, countAtOrBefore(cell.times, Math.min(now, mark.to)) - countAtOrBefore(cell.times, mark.from - 1));

/** The counted number the author marked as the one the verdict is about, when some recording can count it. */
export const heroRow = (rows: readonly MetricRow[]) => rows.find((row) => row.headline && row.live && row.cells.some((cell) => cell.live));

/**
 * A written result that only repeats the hero: one take, placed under the same recordings, with the same totals the
 * recordings count. The panel leaves it out so one result is not said twice; the details keep every written row.
 */
export function echoesHero(row: MetricRow, hero: MetricRow) {
  if (row.live || (row.takes ?? 1) > 1 || row.cells.length < 2) return false;
  return row.cells.every((cell) => {
    const counted = hero.cells.find((other) => other.side === cell.side);
    return cell.side !== undefined && counted?.final !== undefined && counted.final === cell.final;
  });
}

/** A "good at zero" count every recording shares, so it says nothing about what changed between them. */
export interface QuietRow {
  id: string;
  label: string;
  /** How many each recording counted. */
  count: number;
  /** Every one of them is before the part being compared starts. */
  early: boolean;
  opens?: MetricRow['opens'];
}

const sameKeys = (a: readonly string[] | undefined, b: readonly string[] | undefined) =>
  JSON.stringify((a ?? []).toSorted()) === JSON.stringify((b ?? []).toSorted());

/**
 * Whether a failure count bears on the comparison. It does when the recordings differ in how many or which rows
 * they counted, or when any of them falls inside the part the hero compares. Only the same rows on every recording,
 * all before that part, are background.
 * invariant: a failure only one recording has, or more of on one, is never quiet.
 */
export function quietRow(row: MetricRow, hero: MetricRow | undefined): QuietRow | undefined {
  if (row.good !== 'zero' || !row.live || row.headline || row.cells.length < 2) return;
  const [first, ...rest] = row.cells.map((cell) => cell.live);
  if (!first || first.times.length === 0 || first.agg !== 'count') return;
  if (!rest.every((cell) => cell?.agg === 'count' && cell.times.length === first.times.length && sameKeys(cell.keys, first.keys))) return;
  const inside = row.cells.some((cell) => {
    const start = hero?.cells.find((other) => other.side === cell.side)?.live?.from;
    return start !== undefined && cell.live?.times.some((time) => time >= start);
  });
  if (inside) return;
  const early = Boolean(hero?.cells.some((cell) => cell.live?.from !== undefined));
  return { id: row.id, label: row.label, count: first.times.length, early, opens: row.opens };
}

/** What the panel draws from the numbers: the hero on its own, background failures as one line each, the rest as rows. */
export function panelNumbers(metrics: readonly MetricRow[]) {
  const hero = heroRow(metrics);
  const quiet: QuietRow[] = [];
  const rows: MetricRow[] = [];
  for (const row of metrics) {
    if (row === hero || (hero && echoesHero(row, hero))) continue;
    const line = quietRow(row, hero);
    if (line) quiet.push(line);
    else rows.push(row);
  }
  return { hero, quiet, rows };
}

/** The change between the baseline's total and another recording's, in words that do not need colour. */
export function heroChange(base: number, other: number) {
  const delta = other - base;
  if (delta === 0) return { delta, percent: 0 };
  return { delta, percent: base === 0 ? undefined : Math.round((Math.abs(delta) / Math.abs(base)) * 100) };
}
