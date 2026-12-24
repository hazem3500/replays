import { type OverviewGuideBlock, type OverviewSource, type OverviewSpecV1, parseOverviewMatch } from '../../../shared/overview.ts';
import type { ReplayStep } from '../../../shared/replay.ts';
import { countAtOrBefore } from '../../timeline.ts';

export interface OverviewRequest {
  /** The Network row's id, so a link to this request can open that row. */
  id?: string;
  at: number;
  method: string;
  url: string;
  failed: boolean;
  status?: number;
}

export interface OverviewConsole {
  at: number;
  level: string;
  message: string;
}

/** What a spec's matchers count: the recording's own rows, on the player's clock. */
export interface OverviewData {
  steps: readonly ReplayStep[];
  requests: readonly OverviewRequest[];
  console: readonly OverviewConsole[];
}

export interface ResolvedChip {
  text: string;
  tone?: 'danger';
}

/** One moment of the story, ready to draw; `step` is set when it is one of the recording's steps. */
export interface ResolvedBeat {
  /** Stable for the beat's place in its block, so the list can key rows without using an index. */
  id: string;
  from: number;
  title: string;
  note?: string;
  step?: number;
  chips: readonly ResolvedChip[];
}

export type ResolvedBlock = { id: string } & (
  | { type: 'stat'; label: string; ats: readonly number[]; good?: 'zero' | 'nonzero' }
  | { type: 'beats'; beats: readonly ResolvedBeat[] }
  | { type: 'note'; text: string; from: number }
  | OverviewGuideBlock
);

export const isStoryStep = (step: ReplayStep) => !step.folded && step.kind !== 'stop';

/** One row a matcher found: when, and what it was, so two recordings can be asked whether they found the same things. */
export interface MatchMark {
  at: number;
  key: string;
}

function pathOf(url: string) {
  try {
    return new URL(url).pathname;
  } catch {
    return url.split('?')[0] ?? url;
  }
}

function sourceMarks(source: OverviewSource, data: OverviewData): MatchMark[] {
  if (source.kind === 'steps') return data.steps.filter(isStoryStep).map((step) => ({ at: step.at, key: step.label }));
  if (source.kind === 'network')
    return data.requests
      .filter((request) => source.test(request))
      .map((request) => ({ at: request.at, key: `${request.method.toUpperCase()} ${request.status ?? ''} ${pathOf(request.url)}` }));
  return data.console.filter((entry) => source.test(entry)).map((entry) => ({ at: entry.at, key: `${entry.level} ${entry.message}` }));
}

/** Everything `match` finds, earliest first (an invalid matcher finds nothing). */
export function matchMarks(match: string, data: OverviewData): MatchMark[] {
  let source;
  try {
    source = parseOverviewMatch(match);
  } catch {
    return [];
  }
  return sourceMarks(source, data).sort((a, b) => a.at - b.at);
}

/** Ascending times of everything `match` finds (an invalid matcher finds nothing). */
export const matchTimes = (match: string, data: OverviewData): number[] => matchMarks(match, data).map((mark) => mark.at);

type StatBlock = Extract<OverviewSpecV1['blocks'][number], { type: 'stat' }>;

/**
 * Where a stat starts counting on this recording's clock: 0 with no start, its `from` time, or its `fromStep`'s time.
 * Undefined when the recording has no such step, so nothing is counted from a guessed moment.
 */
export function statStart(block: Pick<StatBlock, 'from' | 'fromStep'>, data: OverviewData): number | undefined {
  if (block.fromStep !== undefined) return data.steps[block.fromStep]?.at;
  return block.from ?? 0;
}

/** What a stat counts on this recording: only rows really in it, at or after its start. */
export function statMarks(block: Pick<StatBlock, 'count' | 'from' | 'fromStep'>, data: OverviewData): MatchMark[] {
  const start = statStart(block, data);
  return start === undefined ? [] : matchMarks(block.count, data).filter((mark) => mark.at >= start);
}

const countIn = (ats: readonly number[], from: number, to: number) => countAtOrBefore(ats, to - 1) - countAtOrBefore(ats, from - 1);

/** `# request(s)`: `#` becomes the count and `(s)` an "s" unless the count is 1; absent, the count then the matcher. */
export function chipText(count: number, label: string | undefined, match: string) {
  if (!label) return `${count} ${match.replace(/^(network|console):\s*/i, '')}`;
  return label.replaceAll('#', String(count)).replaceAll('(s)', count === 1 ? '' : 's');
}

function resolveBeats(
  blockId: string,
  beats: Extract<OverviewSpecV1['blocks'][number], { type: 'beats' }>['beats'],
  data: OverviewData,
): ResolvedBeat[] {
  const placed = beats.flatMap((beat) => {
    const from = beat.at ?? (beat.step === undefined ? undefined : data.steps[beat.step]?.at);
    return from === undefined ? [] : [{ beat, from }];
  });
  placed.sort((a, b) => a.from - b.from);
  return placed.map(({ beat, from }, index) => {
    const to = placed[index + 1]?.from ?? Number.POSITIVE_INFINITY;
    const chips = (beat.chips ?? []).flatMap((chip): ResolvedChip[] => {
      const count = countIn(matchTimes(chip.match, data), from, to);
      return count ? [{ text: chipText(count, chip.label, chip.match), ...(chip.tone ? { tone: chip.tone } : {}) }] : [];
    });
    return {
      id: `${blockId}-${index}`,
      from,
      title: beat.title,
      chips,
      ...(beat.note ? { note: beat.note } : {}),
      ...(beat.step === undefined ? {} : { step: beat.step }),
    };
  });
}

/** The spec's blocks with every matcher already run, so the panel only reads counts at the playhead. */
export function resolveOverview(spec: OverviewSpecV1, data: OverviewData): ResolvedBlock[] {
  return spec.blocks.map((block, position): ResolvedBlock => {
    const id = `block-${position}`;
    if (block.type === 'stat')
      return {
        id,
        type: 'stat',
        label: block.label,
        ats: statMarks(block, data).map((mark) => mark.at),
        ...(block.good ? { good: block.good } : {}),
      };
    if (block.type === 'note') return { id, type: 'note', text: block.text, from: block.from ?? 0 };
    if (block.type === 'beats') return { id, type: 'beats', beats: resolveBeats(id, block.beats, data) };
    return { id, ...block };
  });
}

/** The beat on screen at `time`: the last one that has started, the final one at the end. -1 when there are none. */
export function currentBeat(beats: readonly ResolvedBeat[], time: number, duration: number) {
  if (beats.length === 0) return -1;
  const horizon = time >= duration ? Number.POSITIVE_INFINITY : time;
  return Math.max(
    0,
    beats.findLastIndex((beat) => beat.from <= horizon),
  );
}

/** A stat's tone at `count`: flagged when its `good` side is not the one it is on. */
export const statTone = (good: 'zero' | 'nonzero' | undefined, count: number) =>
  (good === 'zero' && count > 0) || (good === 'nonzero' && count === 0) ? 'danger' : undefined;
