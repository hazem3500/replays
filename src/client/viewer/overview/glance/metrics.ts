import type { OverviewAgg, OverviewBetter, OverviewScenarios } from '../../../../shared/overview.ts';
import { type Change, changeOf, formatDelta, formatValue, median, takesOf } from '../compare.ts';
import { valueAt } from '../layout/series.ts';
import type { FinalSource, GlanceSide, LiveSource, SideContent } from './content.ts';

/** A number that follows one recording's playhead: every moment it counts, and how to fold them. */
export interface LiveCell {
  times: readonly number[];
  values?: readonly number[] | undefined;
  agg: OverviewAgg;
  duration: number;
  keys?: readonly string[] | undefined;
  /** Where counting starts on the recording's own clock, when it is not the start. */
  from?: number | undefined;
  fromTitle?: string | undefined;
}

/** One recording's (or one authored side's) part of a number. */
export interface MetricCell {
  key: string;
  /** The recording it belongs to; absent when the author's side name could not be tied to a recording. */
  side?: string | undefined;
  /** The author's own side name ("main", "PR"), shown when there is no recording to name. */
  label?: string | undefined;
  /** Counted from the recording as it plays; absent for a result somebody wrote down. */
  live?: LiveCell | undefined;
  /** Where the number ends up, when that is a number. */
  final?: number | undefined;
  /** The end value as the reader sees it; absent when a rate has no total, or the series was not recorded. */
  text?: string | undefined;
  missing?: true | undefined;
  change?: { text: string; tone: Change } | undefined;
}

export interface MetricRow {
  id: string;
  label: string;
  /** True only when every cell is counted from a recording: the row may be shown counting up. */
  live: boolean;
  good?: 'zero' | 'nonzero' | undefined;
  cells: MetricCell[];
  /** The recording whose author wrote this row, when it is not every recording's. */
  from?: string | undefined;
  /** The author marked this counted number as the one the verdict is about. */
  headline?: true | undefined;
  /** The recordings whose author marked it. */
  headlineOf?: readonly string[] | undefined;
  better?: OverviewBetter | undefined;
  opens?: LiveSource['opens'];
  /** The most takes behind either side of a scenario row; absent for a single written number. */
  takes?: number | undefined;
}

/** The number a counted cell shows at `time` on its own recording's clock. */
export function liveValue(cell: LiveCell, time: number) {
  return valueAt(
    {
      captured: true,
      times: [...cell.times],
      ...(cell.values ? { values: [...cell.values] } : {}),
      unit: '',
    },
    cell.agg,
    time,
  );
}

const keyOf = (label: string) => label.trim().replaceAll(/\s+/g, ' ').toLocaleLowerCase();
const bare = (name: string) => keyOf(name.replace(/\s*\([^()]*\)$/, ''));

function total(agg: OverviewAgg, points: { times: readonly number[]; values?: readonly number[] | undefined }) {
  if (agg === 'count') return points.times.length;
  if (agg === 'latest') return points.values?.at(-1) ?? (points.times.length || undefined);
  return;
}

function liveRows(sides: readonly GlanceSide[], sources: ReadonlyArray<readonly LiveSource[]>): MetricRow[] {
  const labels = new Map<string, LiveSource>();
  for (const list of sources) for (const source of list) if (!labels.has(keyOf(source.label))) labels.set(keyOf(source.label), source);
  const baseline = sides.find((side) => side.baseline);
  return [...labels.entries()].map(([key, first]) => {
    const cells = sides.map((side, index): MetricCell => {
      // why: a recording counts with its own author's matcher when it names this number, else with the first author's.
      const source = sources[index]?.find((item) => keyOf(item.label) === key) ?? first;
      const points = source.points(side.data);
      if (!points) return { key: side.id, side: side.id, missing: true };
      const end = total(source.agg, points);
      return {
        key: side.id,
        side: side.id,
        live: {
          times: points.times,
          values: points.values,
          agg: source.agg,
          duration: side.duration,
          keys: points.keys,
          from: points.from,
          fromTitle: points.fromTitle,
        },
        final: end,
        text: end === undefined ? undefined : formatValue(end),
      };
    });
    const base = cells.find((cell) => cell.side === baseline?.id)?.final;
    const named = sources.flatMap((list) => list.filter((item) => keyOf(item.label) === key));
    const markedBy = sides.filter((_, index) => sources[index]?.some((item) => keyOf(item.label) === key && item.headline));
    const better = named.find((item) => item.better)?.better ?? (first.good === 'zero' ? 'lower' : undefined);
    if (base !== undefined && first.agg === 'count')
      for (const cell of cells)
        if (cell.side !== baseline?.id && cell.final !== undefined)
          cell.change = {
            text: formatDelta(base, cell.final),
            tone: changeOf(base, cell.final, better),
          };
    return {
      id: `live-${key}`,
      label: first.label,
      live: true,
      good: first.good,
      cells,
      better,
      opens: first.opens,
      ...(markedBy.length ? { headline: true as const, headlineOf: markedBy.map((side) => side.id) } : {}),
    };
  });
}

/** The recording an author's side name means: by name, or by the suite's declared baseline when two are compared. */
function sideFor(label: string | undefined, role: 'baseline' | 'candidate', sides: readonly GlanceSide[]) {
  const named = label ? sides.filter((side) => bare(side.name) === bare(label)) : [];
  if (named.length === 1) return named[0];
  if (sides.length !== 2 || !sides.some((side) => side.baseline)) return;
  return sides.find((side) => side.baseline === (role === 'baseline'));
}

function pairRow(source: Extract<FinalSource, { kind: 'pair' }>, sides: readonly GlanceSide[], id: string): MetricRow {
  const left = sideFor(source.baselineLabel, 'baseline', sides);
  const right = sideFor(source.candidateLabel, 'candidate', sides);
  const tied = sides.length > 1 && left && right && left.id !== right.id;
  return {
    id,
    label: source.label,
    live: false,
    cells: [
      {
        key: 'baseline',
        side: tied ? left.id : undefined,
        label: source.baselineLabel ?? 'Baseline',
        final: source.baseline,
        text: formatValue(source.baseline, source.unit),
      },
      {
        key: 'candidate',
        side: tied ? right.id : undefined,
        label: source.candidateLabel ?? 'This run',
        final: source.candidate,
        text: formatValue(source.candidate, source.unit),
        change: {
          text: formatDelta(source.baseline, source.candidate, source.unit),
          tone: changeOf(source.baseline, source.candidate, source.better),
        },
      },
    ],
  };
}

const signature = (row: MetricRow) =>
  JSON.stringify([keyOf(row.label), row.cells.map((cell) => [cell.side ?? cell.label, cell.text, cell.change?.text])]);

function finalRows(sides: readonly GlanceSide[], contents: readonly SideContent[]): MetricRow[] {
  const rows = new Map<string, MetricRow & { owners: string[] }>();
  const add = (row: MetricRow, owner: string) => {
    const known = rows.get(signature(row));
    if (known) known.owners.push(owner);
    else rows.set(signature(row), { ...row, owners: [owner] });
  };
  for (const [index, content] of contents.entries()) {
    const side = sides[index];
    if (!side) continue;
    for (const [position, source] of content.finals.entries()) {
      const id = `final-${side.id}-${position}`;
      if (source.kind === 'pair') add(pairRow(source, sides, id), side.id);
      else
        add(
          {
            id,
            label: source.label,
            live: false,
            cells: [{ key: side.id, side: side.id, text: source.text }],
          },
          side.id,
        );
    }
    for (const [block, scenarios] of content.scenarios.entries())
      for (const [position, row] of scenarios.rows.entries())
        add(
          {
            ...scenarioRow(row, scenarios, sides, `scenario-${side.id}-${block}-${position}`),
            takes: Math.max(takesOf(row.baseline).length, takesOf(row.candidate).length),
          },
          side.id,
        );
  }
  return [...rows.values()].map(({ owners, ...row }) => {
    // why: a row every recording's author wrote, or one whose cells already name recordings, needs no owner label.
    const shared = owners.length === sides.length || row.cells.every((cell) => cell.side);
    return shared ? row : { ...row, from: owners[0] };
  });
}

function scenarioRow(row: OverviewScenarios['rows'][number], scenarios: OverviewScenarios, sides: readonly GlanceSide[], id: string) {
  return pairRow(
    {
      kind: 'pair',
      label: row.label,
      baseline: median(takesOf(row.baseline)),
      candidate: median(takesOf(row.candidate)),
      unit: scenarios.unit,
      better: scenarios.better,
      baselineLabel: scenarios.baselineLabel,
      candidateLabel: scenarios.candidateLabel,
    },
    sides,
    id,
  );
}

const changed = (row: MetricRow) => row.cells.some((cell) => cell.change && cell.change.tone !== 'same');

/**
 * Every number on the page in the order it earns space: first what can be counted as the recordings play, then written
 * results that changed, then the ones that did not. Counted defaults stand in only when no author named a number.
 * invariant: a row is `live` only when its matcher ran on real rows; a written total never is.
 */
export function glanceMetrics(sides: readonly GlanceSide[], contents: readonly SideContent[]): MetricRow[] {
  const authoredLive = contents.map((content) => content.live);
  const anyLive = authoredLive.some((list) => list.length);
  const finals = finalRows(sides, contents);
  const live = liveRows(sides, anyLive ? authoredLive : contents.map((content) => content.defaultLive));
  return [...live, ...finals.filter(changed), ...finals.filter((row) => !changed(row))];
}
