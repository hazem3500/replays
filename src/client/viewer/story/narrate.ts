import type { ReplayBundle, ReplayNetworkEntry } from '../../../shared/replay.ts';
import type { ReplayError } from '../../issues.ts';
import { findCause, isAction, type Cause } from './cause.ts';
import { chapterAt, chapters } from './chapters.ts';

export interface Beat {
  /** The step's index in `bundle.steps`; undefined for a failure no step explains. */
  step?: number;
  at: number;
  text: string;
  /** The page this beat starts, when it is the first beat on it. */
  chapter?: string;
  failing?: true;
}

export interface Story {
  headline: string;
  failed: boolean;
  cause?: Cause;
  beats: Beat[];
  /** "Nothing happened for the last 4 s", when the run idled at its end. */
  tail?: string;
  counts: { steps: number; requests: number; console: number };
  /**
   * 1-based step the run failed on, counted as the home list counts it (every step at or before the failure, at least 1),
   * so "step 4 of 12" reads the same on both screens.
   */
  failedStep?: number;
}

/** "Opened 127.0.0.1:4173/shop": a beat naming only an address, which reads better as the page it landed on. */
const ADDRESS = /^Opened \S*[.:/]\S*$/;

/** An idle end this long is worth a line. */
const IDLE_TAIL_MS = 2000;

/** Imperative, past and -ing forms of the verbs step labels start with. */
const VERBS: ReadonlyArray<readonly [string, string, string]> = [
  ['add', 'added', 'adding'],
  ['apply', 'applied', 'applying'],
  ['change', 'changed', 'changing'],
  ['check', 'checked', 'checking'],
  ['choose', 'chose', 'choosing'],
  ['click', 'clicked', 'clicking'],
  ['close', 'closed', 'closing'],
  ['confirm', 'confirmed', 'confirming'],
  ['create', 'created', 'creating'],
  ['delete', 'deleted', 'deleting'],
  ['edit', 'edited', 'editing'],
  ['enter', 'entered', 'entering'],
  ['export', 'exported', 'exporting'],
  ['fill', 'filled in', 'filling in'],
  ['filter', 'filtered', 'filtering'],
  ['find', 'found', 'finding'],
  ['focus', 'focused', 'focusing'],
  ['go', 'went', 'going'],
  ['inspect', 'inspected', 'inspecting'],
  ['join', 'joined', 'joining'],
  ['load', 'loaded', 'loading'],
  ['log', 'logged', 'logging'],
  ['navigate', 'navigated', 'navigating'],
  ['open', 'opened', 'opening'],
  ['pick', 'picked', 'picking'],
  ['place', 'placed', 'placing'],
  ['press', 'pressed', 'pressing'],
  ['read', 'read', 'reading'],
  ['remove', 'removed', 'removing'],
  ['retry', 'retried', 'retrying'],
  ['review', 'reviewed', 'reviewing'],
  ['save', 'saved', 'saving'],
  ['scroll', 'scrolled', 'scrolling'],
  ['search', 'searched', 'searching'],
  ['select', 'selected', 'selecting'],
  ['send', 'sent', 'sending'],
  ['sign', 'signed', 'signing'],
  ['start', 'started', 'starting'],
  ['submit', 'submitted', 'submitting'],
  ['switch', 'switched', 'switching'],
  ['toggle', 'toggled', 'toggling'],
  ['type', 'typed', 'typing'],
  ['upload', 'uploaded', 'uploading'],
  ['visit', 'visited', 'visiting'],
];

function split(label: string): { verb?: (typeof VERBS)[number]; rest: string } {
  const [first = '', ...words] = label.trim().split(/\s+/);
  const lower = first.toLowerCase();
  const verb = VERBS.find(([base, past]) => base === lower || past === lower);
  return verb ? { verb, rest: words.join(' ') } : { rest: label.trim() };
}

const capital = (text: string) => (text ? text[0]!.toUpperCase() + text.slice(1) : text);
const join = (...parts: string[]) => parts.filter(Boolean).join(' ');

/** "Apply the coupon" reads "Applied the coupon". A label that does not start with a known verb stays as written. */
export function pastTense(label: string): string {
  const { verb, rest } = split(label);
  return verb ? capital(join(verb[1], rest)) : label.trim();
}

/** "Apply the coupon" reads "applying the coupon"; anything else is quoted: "“Coupon form”". */
export function gerund(label: string): string {
  const { verb, rest } = split(label);
  return verb ? join(verb[2], rest) : `“${label.trim()}”`;
}

/** "/api/coupons/SPRING10": the path a person recognises, without the host. */
export function shortPath(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

/** "404 Not Found", or the network error for a request that never got an answer. */
export function statusText(request: Pick<ReplayNetworkEntry, 'status' | 'statusText'>): string {
  return request.status === 0 ? request.statusText || 'No response' : join(String(request.status), request.statusText);
}

function failureText(failure: ReplayError, cause: Cause): string {
  if (cause.request) return `${cause.request.method} ${shortPath(cause.request.url)} answered ${statusText(cause.request)}`;
  return cause.console?.message ?? failure.label.replace(/^Console error: /, '');
}

/** why: the failing beat sits right above the request line that shows the path and status, so it says only what the reply meant. */
function beatFailureText(failure: ReplayError, cause: Cause): string {
  if (!cause.request) return failureText(failure, cause);
  const service = `the ${serviceName(cause.request.url)}`;
  if (cause.request.status === 0) return `${service} never answered`;
  return cause.request.status < 500 ? `${service} turned it down` : `${service} broke`;
}

/** "coupons" in "/api/v1/coupons/SPRING10" reads "coupon service"; a path with nothing to name is "the server". */
export function serviceName(url: string): string {
  const segment = shortPath(url)
    .split(/[/?#]/)
    .find((part) => part && !/^(api|v\d+|graphql|rest)$/i.test(part));
  if (!segment || /\d/.test(segment)) return 'server';
  const words = segment.toLowerCase().replace(/[-_.]+/g, ' ');
  const single = words.endsWith('ies') ? `${words.slice(0, -3)}y` : /[^s]s$/.test(words) ? words.slice(0, -1) : words;
  return `${single} service`;
}

/** The thing a person pressed, named from a plain id or test id ("#apply" reads "Apply"), else the step label in quotes. */
export function subjectOf(step: { label: string; selector?: string }): string {
  const plain = step.selector?.match(/^#([a-z][\w-]*)$/i) ?? step.selector?.match(/^\[data-testid=["']?([\w-]+)["']?\]$/);
  const name = plain?.[1]?.replace(/[-_]+/g, ' ').trim();
  return name ? capital(name) : `“${step.label.trim()}”`;
}

function answered(request: ReplayNetworkEntry): string {
  const from = `from the ${serviceName(request.url)}`;
  return request.status === 0 ? `got no answer ${from}` : `got a ${request.status} ${from}`;
}

/** The sentence a person reads first: the page, the thing they did, and what the server said back. */
function headlineFor(page: string, cause: Cause): string {
  const step = cause.step?.value;
  if (!step || cause.certainty === 'unknown') return `${page} failed: ${failureText(cause.failure, cause)}.`;
  if (cause.certainty === 'probable') return `${page} probably failed after ${gerund(step.label)}.`;
  if (cause.request) return `${page} failed when ${subjectOf(step)} ${answered(cause.request)}.`;
  return `${page} failed after ${gerund(step.label)}.`;
}

/**
 * The run as a few plain sentences: a headline naming the page and the step that broke it, one beat per thing the run
 * did (waits dropped, page changes marked) with the failing one flagged, and how long it idled at the end. Built only
 * from step labels, request paths and status codes: never a typed value.
 */
export function narrate(
  bundle: Pick<ReplayBundle, 'events' | 'steps' | 'meta' | 'network' | 'console'>,
  errors: readonly ReplayError[],
): Story {
  const pages = chapters(bundle);
  const failure = errors[0];
  const cause = failure ? findCause(bundle, failure) : undefined;
  const beats: Beat[] = [];
  let page: string | undefined;
  const push = (step: Omit<Beat, 'chapter'>) => {
    const name = chapterAt(pages, step.at)?.name;
    const beat = name && ADDRESS.test(step.text) ? { ...step, text: `Opened ${name}` } : step;
    beats.push(name && name !== page ? { ...beat, chapter: name } : beat);
    page = name;
  };
  let placed = false;
  bundle.steps.forEach((step, index) => {
    if (!isAction(step)) return;
    if (cause && !placed && cause.certainty === 'unknown' && step.at > cause.failure.at) {
      push({ at: cause.failure.at, text: capital(beatFailureText(cause.failure, cause)), failing: true });
      placed = true;
    }
    const failing = cause?.step?.index === index;
    const text = failing ? `${pastTense(step.label)}, but ${beatFailureText(cause.failure, cause)}` : pastTense(step.label);
    // invariant: the failing beat sits at the failure, so the beat, the flag, the header and the bug report share one time.
    push({ step: index, at: failing ? cause.failure.at : step.at, text, ...(failing ? { failing: true as const } : {}) });
  });
  if (cause && !placed && cause.certainty === 'unknown')
    push({ at: cause.failure.at, text: capital(beatFailureText(cause.failure, cause)), failing: true });
  const lastAt = Math.max(0, ...beats.map((beat) => beat.at));
  const idle = bundle.meta.duration - lastAt;
  const where = chapterAt(pages, cause?.failure.at ?? bundle.meta.duration)?.name ?? 'The run';
  return {
    headline: cause ? headlineFor(where, cause) : 'Nothing failed in this run.',
    failed: Boolean(cause),
    ...(cause ? { cause } : {}),
    beats,
    ...(beats.length && idle >= IDLE_TAIL_MS ? { tail: `Nothing happened for the last ${Math.round(idle / 1000)} s` } : {}),
    counts: { steps: bundle.steps.length, requests: bundle.network.length, console: bundle.console.length },
    ...(cause && bundle.steps.length ? { failedStep: Math.max(1, bundle.steps.filter((step) => step.at <= cause.failure.at).length) } : {}),
  };
}
