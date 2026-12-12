import { counterAt, resolveSeries, type BlockSide, type BlockV2, type SeriesSource } from '../../../../shared/overview-v2.ts';
import { formatClock, type ReplayStep } from '../../../../shared/replay.ts';

/** What a block may read from playback. In a compare view each column passes its own run's values. */
export interface PlaybackInput {
  time: number;
  duration: number;
  step: number;
  playing: boolean;
  side?: BlockSide | undefined;
}

export function stepIndexAt(steps: readonly Pick<ReplayStep, 'at'>[], time: number) {
  let index = -1;
  for (const [at, step] of steps.entries()) if (step.at <= time) index = at;
  return index;
}

export function stepRef(steps: readonly Pick<ReplayStep, 'label'>[], ref: string | number) {
  return typeof ref === 'number' ? (ref >= 0 && ref < steps.length ? ref : -1) : steps.findIndex((step) => step.label === ref);
}

/** Where a block sits on the clock, for highlighting and ticking; undefined for blocks with no time of their own. */
export function blockSpan(block: BlockV2, steps: readonly Pick<ReplayStep, 'at' | 'label'>[], duration: number) {
  if (block.when?.step !== undefined) {
    const index = stepRef(steps, block.when.step);
    if (index === -1) return undefined;
    return { from: steps[index]?.at ?? 0, to: steps[index + 1]?.at ?? duration };
  }
  if (block.when?.from !== undefined || block.when?.to !== undefined) return { from: block.when.from ?? 0, to: block.when.to ?? duration };
  if (block.type === 'moment' || block.type === 'diff') return { from: block.at, to: block.at + 1500 };
  if (block.type === 'frames') return { from: block.from, to: block.to };
  if (block.type === 'note' && block.at !== undefined) return { from: block.at, to: block.at + 1500 };
  return undefined;
}

/** Hidden blocks show only while editing; `side` limits a block to one compare column; `when` to its window. */
export function isShown(block: BlockV2, input: PlaybackInput, steps: readonly Pick<ReplayStep, 'at' | 'label'>[], editing: boolean) {
  if (block.side && input.side && block.side !== input.side) return false;
  if (editing) return true;
  if (block.hidden) return false;
  if (!block.when) return true;
  const span = blockSpan(block, steps, input.duration);
  return span !== undefined && input.time >= span.from && input.time < span.to;
}

export type LiveState = 'current' | 'past' | 'future' | undefined;

export function liveState(block: BlockV2, input: PlaybackInput, steps: readonly Pick<ReplayStep, 'at' | 'label'>[]): LiveState {
  if (block.live === 'none') return undefined;
  const span = blockSpan(block, steps, input.duration);
  if (!span) return undefined;
  if (input.time < span.from) return 'future';
  if (input.time >= span.to) return block.live === 'current' ? undefined : 'past';
  return 'current';
}

/** Fills `{step}`, `{time}` and `{count}`; any other brace text stays as written. Plain string replacement only. */
export function fillTokens(text: string, input: PlaybackInput, steps: readonly Pick<ReplayStep, 'label'>[], count?: number) {
  return text
    .replaceAll('{step}', steps[input.step]?.label ?? 'Before the first step')
    .replaceAll('{time}', formatClock(input.time))
    .replaceAll('{count}', count === undefined ? '0' : String(count));
}

/** The first counter block's value at the playhead, for `{count}` in notes. */
export function firstCount(blocks: readonly BlockV2[], source: SeriesSource, time: number) {
  const counter = blocks.find((block) => block.type === 'counter');
  if (counter?.type !== 'counter') return undefined;
  const series = resolveSeries(counter.series, counter.filter, source);
  return series.captured ? counterAt(series.points, counter.agg, time) : undefined;
}
