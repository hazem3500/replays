import { stepKey, normalise } from '../../../compare/diverge.ts';
import { commonSequence } from '../../../compare/step-align.ts';
import type { OverviewTab } from '../../../../shared/overview.ts';
import type { GlanceSide, SideContent, StepSource } from './content.ts';

/** Where one recording stands on a row: its own moment, or none when the row only opens a tab. */
export interface StepMember {
  side: string;
  at?: number | undefined;
  /** Index into the recording's own steps, when the row names a recorded step. */
  step?: number | undefined;
}

/** One line of "where to look": one place, with the recordings that have it and each one's own time. */
export interface StepRow {
  id: string;
  kind: StepSource['kind'];
  title: string;
  detail?: string | undefined;
  tab?: OverviewTab | undefined;
  filter?: string | undefined;
  tone?: StepSource['tone'];
  members: StepMember[];
}

type Keyed = Pick<StepSource, 'kind' | 'title' | 'tab' | 'filter'>;

/** Exact match only: same kind, same title once run-specific values are taken out, same place to open. */
const keyOf = (step: Keyed) => [step.kind, normalise(step.title), step.tab ?? '', normalise(step.filter ?? '')].join('|');

/** Keys as the merge compares them: one that repeats in a list could pair with the wrong twin, so it matches nothing. */
function matchable(items: readonly Keyed[], mark: string) {
  const keys = items.map(keyOf);
  return keys.map((key, index) => (keys.indexOf(key) === keys.lastIndexOf(key) ? key : `${mark}${index}|${key}`));
}

const memberOf = (side: string, step: StepSource): StepMember => ({
  side,
  at: step.at,
  step: step.step,
});

const rowOf = (side: string, step: StepSource, id: string): StepRow => ({
  id,
  kind: step.kind,
  title: step.title,
  detail: step.detail,
  tab: step.tab,
  filter: step.filter,
  tone: step.tone,
  members: [memberOf(side, step)],
});

/**
 * Folds one recording's steps into the rows so far. Equal keys, in order, become one row that gains this recording;
 * everything else keeps its own row, placed before the next matched row it precedes.
 */
function fold(rows: StepRow[], side: string, steps: readonly StepSource[]): StepRow[] {
  const pairs = commonSequence(matchable(rows, 'row'), matchable(steps, 'step'));
  const out: StepRow[] = [];
  let rowIndex = 0;
  let stepIndex = 0;
  const add = (index: number) => {
    const step = steps[index];
    if (step) out.push(rowOf(side, step, `${side}-${index}`));
  };
  for (const [matchedRow, matchedStep] of pairs) {
    out.push(...rows.slice(rowIndex, matchedRow));
    while (stepIndex < matchedStep) add(stepIndex++);
    const row = rows[matchedRow];
    const step = steps[matchedStep];
    if (row && step) out.push({ ...row, members: [...row.members, memberOf(side, step)] });
    rowIndex = matchedRow + 1;
    stepIndex = matchedStep + 1;
  }
  out.push(...rows.slice(rowIndex));
  while (stepIndex < steps.length) add(stepIndex++);
  return out;
}

/**
 * Rows that name a recorded step reach a recording that has no steps of its own written: the same recorded step
 * (equal key, found once) gives that recording its own time. Anything less certain stays one-sided.
 */
function lend(rows: StepRow[], sides: readonly GlanceSide[], contents: readonly SideContent[]): StepRow[] {
  return rows.map((row) => {
    const source =
      row.members.find((member) => member.step !== undefined && member.at === undefined) ??
      row.members.find((member) => member.step !== undefined);
    const owner = sides.find((side) => side.id === source?.side);
    const recorded = source?.step === undefined ? undefined : owner?.data.steps[source.step];
    if (!recorded) return row;
    const extra = sides.flatMap((side, index): StepMember[] => {
      if (row.members.some((member) => member.side === side.id) || contents[index]?.steps.length) return [];
      const found = side.data.steps.flatMap((step, position) => (stepKey(step) === stepKey(recorded) ? [{ step, position }] : []));
      const only = found.length === 1 ? found[0] : undefined;
      return only ? [{ side: side.id, at: only.step.at, step: only.position }] : [];
    });
    return extra.length ? { ...row, members: [...row.members, ...extra] } : row;
  });
}

/**
 * The page's one list of places to look. Written steps come first; moments counted from a recording's own steps and
 * failures fill in only when no recording has a written step, so a side with no spec adds nothing that was not asked.
 * invariant: two rows are never merged on a guess (position, a similar title or a nearby time): only equal keys merge.
 */
export function glanceSteps(sides: readonly GlanceSide[], contents: readonly SideContent[]): StepRow[] {
  const written = contents.some((content) => content.steps.length);
  const lists = contents.map((content) => (written ? content.steps : content.defaultSteps));
  let rows: StepRow[] = [];
  for (const [index, side] of sides.entries()) rows = fold(rows, side.id, lists[index] ?? []);
  return lend(rows, sides, contents);
}

/** A row's member for `side`, if it has one. */
export const memberFor = (row: StepRow, side: string) => row.members.find((member) => member.side === side);

/**
 * The one time a row shows when every recording's own time will not fit beside its title: the focused recording's,
 * else the first that has one. `differs` is set when another recording reaches the row at a different moment, out of `count` that do.
 */
export function collapsedTime(row: StepRow, sides: readonly GlanceSide[]) {
  const timed = row.members.flatMap((member) => {
    const side = sides.find((candidate) => candidate.id === member.side);
    return side && member.at !== undefined ? [{ side, at: member.at }] : [];
  });
  const lead = timed.find((entry) => entry.side.focused) ?? timed[0];
  if (!lead) return;
  return { ...lead, count: timed.length, differs: timed.some((entry) => entry.at !== lead.at) };
}

/**
 * The one recording that wrote every step of a comparison, so the list can say so once instead of on each row;
 * undefined when several recordings wrote steps, or none did.
 */
export function stepOwner({ sides, contents }: { sides: readonly GlanceSide[]; contents: readonly SideContent[] }) {
  if (sides.length < 2) return;
  const writers = sides.filter((_, index) => contents[index]?.steps.length);
  return writers.length === 1 ? writers[0] : undefined;
}

/** A recording's place on the comparison's shared ruler: the playhead now and where one of its own moments falls. */
export interface StepClock {
  now: number;
  shared: (time: number) => number;
}

/** The latest moment, on the shared ruler, of a row some recording has reached; nothing while all are before it. */
function reachedAt(row: StepRow, clocks: ReadonlyMap<string, StepClock>) {
  const moments = row.members.flatMap((member) => {
    const clock = clocks.get(member.side);
    const moment = member.at === undefined ? undefined : clock?.shared(member.at);
    return clock === undefined || moment === undefined || moment > clock.now ? [] : [moment];
  });
  return moments.length ? Math.max(...moments) : undefined;
}

/**
 * Where playback is in the list: which rows some recording has reached, and the one whose moment is latest on the
 * shared ruler. Rows are in the authors' order, not time order, and a recording that waits for another or has ended
 * stops its own clock, so only a row's place on the shared ruler says which one is being played.
 */
export function stepProgress(rows: readonly StepRow[], clocks: ReadonlyMap<string, StepClock>) {
  const moments = rows.map((row) => reachedAt(row, clocks));
  let current = -1;
  for (const [index, moment] of moments.entries()) {
    if (moment !== undefined && moment >= (moments[current] ?? -Infinity)) current = index;
  }
  return { current, reached: moments.map((moment) => moment !== undefined) };
}
