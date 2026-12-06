import { formatClock, type ReplayNetworkEntry, type ReplayStep } from '../../shared/replay.ts';

/** One thing a recording did, as the comparison reads it. */
export interface Moment {
  at: number;
  /** What it did, in words: a step's label, or "POST /v1/orders answered 422". */
  text: string;
}

/** Where two recordings first stop doing the same thing; a side without a moment had run out by then. */
export interface Divergence {
  /** On the focused recording's clock. */
  at: number;
  /** How many moments matched before this one; 0 means the two runs part at once. */
  index: number;
  focus: Moment | undefined;
  other: Moment | undefined;
}

interface RecordingLike {
  steps: readonly ReplayStep[];
  network: readonly ReplayNetworkEntry[];
}

const QUOTED = /"[^"]*"|'[^']*'|“[^”]*”|‘[^’]*’/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
// invariant: an id is a long token that carries a digit ("ord_8f2k91", "SPRING10"); plain words stay.
const TOKEN = /\b(?=[\w-]*\d)[\w-]{8,}\b/g;
const NUMBER = /\d+(?:[.,]\d+)*/g;

/**
 * Text with what changes run to run taken out: quoted values, ids and numbers. Two runs that typed different emails
 * or got different order ids still read the same.
 */
export function normalise(text: string): string {
  return text
    .replace(QUOTED, '""')
    .replace(UUID, ':id')
    .replace(TOKEN, ':id')
    .replace(NUMBER, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase();
}

function pathOf(url: string): string {
  try {
    return new URL(url, 'http://replay.invalid').pathname;
  } catch {
    return url.split(/[?#]/)[0] ?? url;
  }
}

const stepMoments = (steps: readonly ReplayStep[]) =>
  steps
    .filter((step) => !step.folded)
    .map((step) => ({ moment: { at: step.at, text: step.label }, key: `${step.kind} ${normalise(step.label)}` }));

// why: the status stays exact (a 200 and a 422 are the difference that matters); the path loses its ids.
const requestMoments = (network: readonly ReplayNetworkEntry[]) =>
  network.map((entry) => {
    const path = pathOf(entry.url);
    return {
      moment: { at: entry.at, text: `${entry.method} ${path} answered ${entry.status || 'nothing'}` },
      key: `${entry.method} ${normalise(path)} ${entry.status}`,
    };
  });

type Keyed = ReturnType<typeof stepMoments>;

function firstMismatch(focus: Keyed, other: Keyed): Divergence | undefined {
  for (let index = 0; index < Math.max(focus.length, other.length); index += 1) {
    const mine = focus[index];
    const theirs = other[index];
    if (mine?.key === theirs?.key) continue;
    const at = mine?.moment.at ?? focus.at(-1)?.moment.at ?? 0;
    return { at, index, focus: mine?.moment, other: theirs?.moment };
  }
  return undefined;
}

/**
 * The first point where `other` stops doing what `focus` did, or undefined when they match. Steps and requests are
 * walked as two lists, since a request and the step that caused it can land in either order run to run; the earlier
 * of the two mismatches wins.
 */
export function firstDivergence(focus: RecordingLike, other: RecordingLike): Divergence | undefined {
  const found = [
    firstMismatch(stepMoments(focus.steps), stepMoments(other.steps)),
    firstMismatch(requestMoments(focus.network), requestMoments(other.network)),
  ].filter((item) => item !== undefined);
  return found.toSorted((a, b) => a.at - b.at)[0];
}

const did = (name: string, moment: Moment | undefined) => (moment ? `${name}: ${moment.text}` : `${name} had ended`);

/**
 * "Differs at 0:05.7", then "Before: POST /v1/coupons answered 200. After: POST /v1/coupons answered 422." Runs that
 * part at once are different journeys, so listing their first moments would only repeat the titles.
 */
export function divergenceText(divergence: Divergence, names: { focus: string; other: string }): { lead: string; detail: string } {
  if (!divergence.index) return { lead: 'Different paths', detail: 'These runs part from the first step.' };
  return {
    lead: `Differs at ${formatClock(divergence.at)}`,
    detail: `${did(names.focus, divergence.focus)}. ${did(names.other, divergence.other)}.`,
  };
}

/** Across every other recording on the stage: the one that parts from the focused recording first, and where. */
export function earliestDivergence<T extends { bundle: RecordingLike }>(focus: { bundle: RecordingLike }, others: readonly T[]) {
  const found = others.flatMap((other) => {
    const divergence = firstDivergence(focus.bundle, other.bundle);
    return divergence ? [{ divergence, other }] : [];
  });
  return found.toSorted((a, b) => a.divergence.at - b.divergence.at)[0];
}
