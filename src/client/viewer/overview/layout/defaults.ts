import type {
  LayoutCard,
  LayoutDataBlock,
  LayoutHero,
  LayoutMetric,
  LayoutMoment,
  LayoutVerdict,
  OverviewAnchor,
  OverviewLayoutName,
  OverviewLayoutSpec,
} from '../../../../shared/overview.ts';
import { formatClock, type ReplayStep } from '../../../../shared/replay.ts';
import { isStoryStep } from '../resolve.ts';
import { isTrivialFailure } from './trivial-failure.ts';
import type { LayoutData } from './series.ts';

export type SlotName = 'verdict' | 'hero' | 'lookHere' | 'changes' | 'timeline' | 'data';
/** Who filled a slot: the author's spec, or the default built from the session's facts. */
export type SlotSource = 'author' | 'default';

/** The earliest failed request or console error, from the recording's own rows: where the verdict's link goes. */
export interface FirstFailure {
  what: string;
  at: number;
  tab: 'network' | 'console';
  requestId?: string;
}

export interface ResolvedLayout {
  layout: OverviewLayoutName;
  verdict: LayoutVerdict;
  /** Absent when nothing failed; never written by an author. */
  failure: FirstFailure | undefined;
  hero: LayoutHero;
  lookHere: LayoutCard[];
  changes: { id: string; metrics: LayoutMetric[] };
  timeline: { id: string; moments: (LayoutMoment & { time: number })[] };
  data: LayoutDataBlock[];
  sources: Record<SlotName, SlotSource>;
  pinned: ReadonlySet<string>;
  revision: number | undefined;
}

const STRINGS = {
  failedTitle: (requests: number, errors: number) =>
    [
      requests ? `${requests} failed request${requests === 1 ? '' : 's'}` : '',
      errors ? `${errors} console error${errors === 1 ? '' : 's'}` : '',
    ]
      .filter(Boolean)
      .join(' and '),
  passTitle: 'No failed requests or console errors',
  passSummary: (steps: number, at: number) => `${steps} steps in ${formatClock(at)}.`,
  heroFailure: 'Where it first went wrong',
  heroLast: 'How it ended',
  failedCard: 'The request that failed',
  errorCard: 'The console error',
  slowCard: 'The slowest interaction',
  warnCard: 'The first warning',
  firstCard: 'Where it starts',
  lastCard: 'Where it ends',
  slowWhy: (ms: number) => `Took ${Math.round(ms)} ms to respond.`,
  failed: 'Failed requests',
  errors: 'Console errors',
  chart: 'Requests over time',
};

/** Path only, so a card never shows a host or query. */
export function shortUrl(url: string) {
  try {
    return new URL(url).pathname;
  } catch {
    return url.split('?')[0] ?? url;
  }
}

export const anchorTime = (anchor: OverviewAnchor, steps: readonly ReplayStep[]) =>
  anchor.at ?? (anchor.step === undefined ? 0 : (steps[anchor.step]?.at ?? 0));

const isNamedStep = (step: ReplayStep) => isStoryStep(step) && !(step.kind === 'wait' && /^wait for/i.test(step.label));

function facts(data: LayoutData) {
  const failed = data.requests.filter((row) => row.failed && !isTrivialFailure(row));
  const errors = data.console.filter((row) => row.level === 'error');
  const warns = data.console.filter((row) => row.level === 'warn');
  const slow = (data.performance?.entries ?? [])
    .filter((entry) => entry.kind === 'slow-interaction')
    .toSorted((a, b) => b.value - a.value || a.at - b.at)[0];
  const named = data.steps.filter(isNamedStep);
  return { failed, errors, warns, slow, named };
}

/** Which kinds of counted failure a recording has, for words that must name them without their counts. */
export function failureKinds(data: LayoutData) {
  const { failed, errors } = facts(data);
  return { requests: failed.length > 0, errors: errors.length > 0 };
}

/** A request wins a tie with a console error at the same moment: the error is usually its echo. */
const earliest = <Row extends { at: number }>(rows: readonly Row[]) =>
  rows.reduce<Row | undefined>((first, row) => (first && first.at <= row.at ? first : row), undefined);

export function firstFailure(data: LayoutData): FirstFailure | undefined {
  const { failed, errors } = facts(data);
  // why: imported bundles need not list rows in time order, so the earliest is found, not assumed first.
  const request = earliest(failed);
  const error = earliest(errors);
  if (request && (!error || request.at <= error.at))
    return {
      what: `${request.method} ${shortUrl(request.url)}`,
      at: request.at,
      tab: 'network',
      ...(request.id ? { requestId: request.id } : {}),
    };
  return error ? { what: error.message, at: error.at, tab: 'console' } : undefined;
}

// why: a failing default carries no summary, because the card's first-failure link already says where it went wrong.
function defaultVerdict(data: LayoutData, duration: number): LayoutVerdict {
  const { failed, errors, named } = facts(data);
  if (!failed.length && !errors.length)
    return { id: 'verdict', result: 'pass', title: STRINGS.passTitle, summary: STRINGS.passSummary(named.length, duration) };
  return { id: 'verdict', result: 'fail', title: STRINGS.failedTitle(failed.length, errors.length) };
}

function defaultHero(data: LayoutData, duration: number): LayoutHero {
  const { failed, errors } = facts(data);
  const first = [
    ...failed.map((row) => ({ at: row.at, caption: `${row.method} ${shortUrl(row.url)} answered ${row.status ?? 'nothing'}` })),
    ...errors.map((row) => ({ at: row.at, caption: row.message })),
  ].toSorted((a, b) => a.at - b.at)[0];
  if (first) return { id: 'hero', title: STRINGS.heroFailure, caption: first.caption, at: first.at };
  return { id: 'hero', title: STRINGS.heroLast, at: Math.max(0, duration - 1) };
}

function defaultCards(data: LayoutData, duration: number): LayoutCard[] {
  const { failed, errors, warns, slow, named } = facts(data);
  // why: imported bundles need not list rows in time order, so the earliest is found, not assumed first.
  const request = earliest(failed);
  const error = earliest(errors);
  const warn = warns[0];
  const last = named.at(-1);
  const candidates: (LayoutCard | undefined)[] = [
    request && {
      id: 'look-failed',
      title: STRINGS.failedCard,
      why: `${request.method} ${shortUrl(request.url)} answered ${request.status ?? 'nothing'}.`,
      tab: 'network',
      filter: 'failed',
      at: request.at,
    },
    error && { id: 'look-error', title: STRINGS.errorCard, why: error.message, tab: 'console', filter: 'error', at: error.at },
    slow && { id: 'look-slow', title: STRINGS.slowCard, why: STRINGS.slowWhy(slow.value), tab: 'performance', at: slow.at },
    warn && { id: 'look-warn', title: STRINGS.warnCard, why: warn.message, tab: 'console', filter: 'warn', at: warn.at },
    { id: 'look-first', title: STRINGS.firstCard, why: named[0]?.label ?? '', tab: 'network', at: 0 },
    { id: 'look-last', title: STRINGS.lastCard, why: last?.label ?? '', tab: 'console', at: last?.at ?? duration },
  ];
  return candidates.filter((card): card is LayoutCard => card !== undefined).slice(0, 3);
}

/**
 * Counters only for what really went wrong: a recording that failed nothing has nothing to count, and a request total
 * says nothing about what the author meant to show.
 * invariant: the labels never change with the count, because the comparison merges one recording's counter with another's by label.
 */
function defaultMetrics(data: LayoutData): LayoutMetric[] {
  const { failed, errors } = facts(data);
  return [
    ...(failed.length
      ? [{ id: 'm-failed', label: STRINGS.failed, query: { series: 'network.failed' }, good: 'zero' } satisfies LayoutMetric]
      : []),
    ...(errors.length
      ? [
          {
            id: 'm-errors',
            label: STRINGS.errors,
            query: { series: 'console.entries', filter: { level: 'error' } },
            good: 'zero',
          } satisfies LayoutMetric,
        ]
      : []),
  ];
}

function defaultMoments(data: LayoutData): LayoutMoment[] {
  const { failed, errors, named } = facts(data);
  const steps = named.map((step): LayoutMoment => ({
    id: `step-${data.steps.indexOf(step)}`,
    title: step.label,
    step: data.steps.indexOf(step),
  }));
  const failures = [
    ...failed.map((row, index): LayoutMoment => ({
      id: `fail-${index}`,
      title: `${row.method} ${shortUrl(row.url)} answered ${row.status ?? 'nothing'}`,
      at: row.at,
      tone: 'danger',
    })),
    ...errors.map((row, index): LayoutMoment => ({ id: `error-${index}`, title: row.message, at: row.at, tone: 'danger' })),
  ];
  return [...steps, ...failures];
}

const DEFAULT_DATA: LayoutDataBlock[] = [
  { id: 'chart-requests', kind: 'chart', title: STRINGS.chart, query: { series: 'network.requests' } },
  {
    id: 'tracks',
    kind: 'tracks',
    tracks: [{ series: 'steps' }, { series: 'network.requests' }, { series: 'network.failed' }, { series: 'console.entries' }],
  },
];

const source = (filled: boolean): SlotSource => (filled ? 'author' : 'default');

/** The spec's slots, each empty one filled from the session's facts; timeline notes people added always stay. */
export function resolveLayout(spec: OverviewLayoutSpec, data: LayoutData, duration: number): ResolvedLayout {
  const { slots } = spec;
  const authored = slots.timeline?.moments ?? [];
  const onlyNotes = authored.every((moment) => moment.by === 'human' || moment.by === 'cli');
  const moments = (onlyNotes ? [...defaultMoments(data), ...authored] : authored)
    .map((moment) => ({ ...moment, time: anchorTime(moment, data.steps) }))
    .toSorted((a, b) => a.time - b.time);
  return {
    layout: spec.layout,
    verdict: slots.verdict ?? defaultVerdict(data, duration),
    failure: firstFailure(data),
    hero: slots.hero ?? defaultHero(data, duration),
    lookHere: slots.lookHere ?? defaultCards(data, duration),
    changes: slots.changes ?? { id: 'changes', metrics: defaultMetrics(data) },
    timeline: { id: slots.timeline?.id ?? 'timeline', moments },
    data: slots.data ?? DEFAULT_DATA,
    sources: {
      verdict: source(Boolean(slots.verdict)),
      hero: source(Boolean(slots.hero)),
      lookHere: source(Boolean(slots.lookHere)),
      changes: source(Boolean(slots.changes)),
      timeline: source(!onlyNotes),
      data: source(Boolean(slots.data)),
    },
    pinned: new Set(spec.pinned ?? []),
    revision: spec.revision,
  };
}
