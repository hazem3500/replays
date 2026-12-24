import {
  type OverviewAgg,
  type OverviewBetter,
  type OverviewResult,
  type OverviewScenarios,
  type OverviewSpec,
  type OverviewTab,
  redactOverview,
} from '../../../../shared/overview.ts';
import type { ContextFact } from '../context-facts.ts';
import { resolveLayout } from '../layout/defaults.ts';
import { type LayoutData, seriesPoints } from '../layout/series.ts';
import { statMarks, statStart } from '../resolve.ts';
import { summaryVerdict } from '../summary-verdict.ts';

/** One recording as the glance page reads it: who it is, its own rows and clock, and whatever its author wrote. */
export interface GlanceSide {
  id: string;
  name: string;
  /** 1 to 9, the recording's colour on the stage; a single recording has none. */
  colour?: number | undefined;
  /** The suite declared this recording the baseline of the comparison. */
  baseline: boolean;
  /** The recording the viewer's steps and "Showing" switch point at. */
  focused: boolean;
  data: LayoutData;
  duration: number;
  spec?: OverviewSpec | undefined;
  /** The markdown summary of this recording's suite run. */
  summary?: string | undefined;
  facts: readonly ContextFact[];
}

export interface SideVerdict {
  result: OverviewResult;
  title: string;
  detail?: string | undefined;
  /** `facts`: counted from the recording, nobody wrote it. */
  source: 'author' | 'summary' | 'facts';
}

/** A number that can be counted from any recording's rows, so it can follow each playhead. */
export interface LiveSource {
  label: string;
  good?: 'zero' | 'nonzero' | undefined;
  agg: OverviewAgg;
  /** Undefined when the recorder never measured this series for `data`, or the step it counts from is not in it. */
  points: (data: LayoutData) => LivePoints | undefined;
  /** The author marked this the number the verdict is about. */
  headline?: boolean | undefined;
  better?: OverviewBetter | undefined;
  /** The list that shows the counted rows themselves. */
  opens?: { tab: 'network' | 'console'; filter: string } | undefined;
}

export interface LivePoints {
  times: readonly number[];
  values?: readonly number[] | undefined;
  /** What each counted row was, so two recordings can be asked whether they counted the same things. */
  keys?: readonly string[] | undefined;
  /** Where counting starts on the recording's own clock, when it is not the start. */
  from?: number | undefined;
  /** The recorded step counting starts at. */
  fromTitle?: string | undefined;
}

const LISTS: ReadonlyMap<string, NonNullable<LiveSource['opens']>> = new Map([
  ['network:failed', { tab: 'network', filter: 'failed' }],
  ['console:error', { tab: 'console', filter: 'error' }],
  ['console:warn', { tab: 'console', filter: 'warn' }],
]);

type StatBlock = Extract<Extract<OverviewSpec, { version: 1 }>['blocks'][number], { type: 'stat' }>;

function statPoints(block: StatBlock, data: LayoutData): LivePoints | undefined {
  const from = statStart(block, data);
  if (from === undefined) return;
  const marks = statMarks(block, data);
  return {
    times: marks.map((mark) => mark.at),
    keys: marks.map((mark) => mark.key),
    ...(from > 0 ? { from } : {}),
    ...(block.fromStep === undefined ? {} : { fromTitle: data.steps[block.fromStep]?.label }),
  };
}

/** An authored result: two numbers under the author's own side names, or a fixed text value. */
export type FinalSource =
  | {
      kind: 'pair';
      label: string;
      baseline: number;
      candidate: number;
      unit?: string | undefined;
      better?: OverviewBetter | undefined;
      baselineLabel?: string | undefined;
      candidateLabel?: string | undefined;
    }
  | { kind: 'text'; label: string; text: string };

export interface StepSource {
  kind: 'look' | 'moment';
  title: string;
  detail?: string | undefined;
  tab?: OverviewTab | undefined;
  filter?: string | undefined;
  tone?: 'danger' | 'warn' | 'good' | undefined;
  /** The recording's own time; absent for a step that only opens a tab. */
  at?: number | undefined;
  /** Set when the author anchored it to a recorded step and no time: the same step can be found in another recording. */
  step?: number | undefined;
}

/** What one recording contributes, already split into what was written and what was counted from its rows. */
export interface SideContent {
  authored: boolean;
  verdict: SideVerdict | undefined;
  defaultVerdict: SideVerdict;
  live: LiveSource[];
  defaultLive: LiveSource[];
  finals: FinalSource[];
  scenarios: OverviewScenarios[];
  steps: StepSource[];
  defaultSteps: StepSource[];
  notes: string[];
}

const EMPTY_LAYOUT = { version: 2, layout: 'review', slots: {} } as const;

const stepAnchor = (item: { at?: number; step?: number }, data: LayoutData) => {
  const at = item.at ?? (item.step === undefined ? undefined : data.steps[item.step]?.at);
  return {
    ...(at === undefined ? {} : { at }),
    ...(item.at === undefined && item.step !== undefined ? { step: item.step } : {}),
  };
};

const liveFromQuery = (label: string, query: Parameters<typeof seriesPoints>[0], good?: 'zero' | 'nonzero'): LiveSource => ({
  label,
  good,
  agg: query.agg ?? 'count',
  points: (data) => {
    const points = seriesPoints(query, data);
    return points.captured ? { times: points.times, values: points.values } : undefined;
  },
});

function lifted(summary: string | undefined): SideVerdict | undefined {
  const verdict = summaryVerdict(summary);
  return verdict ? { result: verdict.result, title: verdict.title, detail: verdict.detail, source: 'summary' } : undefined;
}

function defaults(side: GlanceSide) {
  const resolved = resolveLayout(EMPTY_LAYOUT, side.data, side.duration);
  const steps = resolved.timeline.moments.map((moment): StepSource => ({
    kind: 'moment',
    title: moment.title,
    tone: moment.tone,
    ...stepAnchor(moment, side.data),
  }));
  return {
    verdict: {
      result: resolved.verdict.result,
      title: resolved.verdict.title,
      detail: resolved.verdict.summary,
      source: 'facts' as const,
    },
    live: resolved.changes.metrics.flatMap((metric) => (metric.query ? [liveFromQuery(metric.label, metric.query, metric.good)] : [])),
    steps,
  };
}

function fromBlocks(side: GlanceSide, spec: Extract<OverviewSpec, { version: 1 }>) {
  const content: Pick<SideContent, 'live' | 'finals' | 'scenarios' | 'steps' | 'notes'> & {
    verdict?: SideVerdict;
  } = {
    live: [],
    finals: [],
    scenarios: [],
    steps: [],
    notes: [],
  };
  for (const block of spec.blocks) {
    if (block.type === 'verdict')
      content.verdict = {
        result: block.result,
        title: block.title,
        detail: block.detail,
        source: 'author',
      };
    else if (block.type === 'stat')
      content.live.push({
        label: block.label,
        good: block.good,
        agg: 'count',
        points: (data) => statPoints(block, data),
        headline: block.headline,
        better: block.better,
        opens: LISTS.get(block.count.replaceAll(/\s+/g, '').toLowerCase()),
      });
    else if (block.type === 'scorecard')
      for (const row of block.rows)
        content.finals.push({
          kind: 'pair',
          label: row.label,
          baseline: row.baseline,
          candidate: row.candidate,
          unit: row.unit,
          better: row.better,
          baselineLabel: block.baselineLabel,
          candidateLabel: block.candidateLabel,
        });
    else if (block.type === 'scenarios') content.scenarios.push(block);
    else if (block.type === 'note') content.notes.push(block.text);
    else if (block.type === 'guide')
      for (const step of block.steps)
        content.steps.push({
          kind: 'look',
          title: step.title,
          detail: step.detail,
          tab: step.tab,
          filter: step.filter,
          ...stepAnchor(step, side.data),
        });
    else
      for (const beat of block.beats)
        content.steps.push({
          kind: 'moment',
          title: beat.title,
          detail: beat.note,
          ...stepAnchor(beat, side.data),
        });
  }
  return content;
}

function fromSlots(side: GlanceSide, spec: Extract<OverviewSpec, { version: 2 }>) {
  const { slots } = spec;
  const verdict: SideVerdict | undefined = slots.verdict
    ? {
        result: slots.verdict.result,
        title: slots.verdict.title,
        detail: slots.verdict.summary,
        source: 'author',
      }
    : undefined;
  const live: LiveSource[] = [];
  const finals: FinalSource[] = [];
  for (const metric of slots.changes?.metrics ?? []) {
    if (metric.query) live.push(liveFromQuery(metric.label, metric.query, metric.good));
    else if (metric.value) finals.push({ kind: 'text', label: metric.label, text: metric.value });
  }
  for (const block of slots.data ?? []) if (block.kind === 'counter') live.push(liveFromQuery(block.label, block.query, block.good));
  const steps = [
    ...(slots.lookHere ?? []).map((card): StepSource => ({
      kind: 'look',
      title: card.title,
      detail: card.why,
      tab: card.tab,
      filter: card.filter,
      ...stepAnchor(card, side.data),
    })),
    ...(slots.timeline?.moments ?? []).map((moment): StepSource => ({
      kind: 'moment',
      title: moment.title,
      detail: moment.note,
      tone: moment.tone,
      ...stepAnchor(moment, side.data),
    })),
  ];
  return { verdict, live, finals, scenarios: [], steps, notes: [] };
}

function authored(side: GlanceSide) {
  if (!side.spec) return;
  // why: a spec stored before guide filters were redacted must not show them, so the page cleans what it draws.
  const spec = redactOverview(side.spec);
  return spec.version === 1 ? fromBlocks(side, spec) : fromSlots(side, spec);
}

/** One recording's content: what its spec says in either format, plus the defaults counted from its own rows. */
export function sideContent(side: GlanceSide): SideContent {
  const fallback = defaults(side);
  const written = authored(side);
  return {
    authored: Boolean(written),
    verdict: written?.verdict ?? lifted(side.summary),
    defaultVerdict: fallback.verdict,
    live: written?.live ?? [],
    defaultLive: fallback.live,
    finals: written?.finals ?? [],
    scenarios: written?.scenarios ?? [],
    steps: written?.steps ?? [],
    defaultSteps: fallback.steps,
    notes: written?.notes ?? [],
  };
}
