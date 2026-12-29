import type { MetricRow } from './metrics.ts';

/** Heights the stylesheet (glance.css) gives each part; the plan and the page must agree on them. */
export const ROW_METRIC = 30;
export const ROW_STEP = 32;
export const ROW_HEAD = 26;
const ANSWER = 40;
const CONTEXT = 28;
const PADDING = 20;
/** Narrower than this the page scrolls (phones); the numbers and steps sit side by side from `TWO_COLUMN_WIDTH`. */
export const SCROLL_WIDTH = 600;
export const TWO_COLUMN_WIDTH = 880;
/** Each recording past the second needs this much more width before the steps can sit beside the numbers. */
const SIDE_WIDTH = 150;
/** How many counted numbers stay pinned on a scrolling page, so a phone keeps them in view. */
export const PINNED_METRICS = 4;

export interface FitInput {
  width: number;
  height: number;
  /** Recordings on the page. */
  sides: number;
  metrics: number;
  /** How many of the numbers are counted while playing; they lead the list and get their own heading. */
  live: number;
  steps: number;
  /** There is a context line to show. */
  context: boolean;
  /** The answer row as measured; it wraps onto more lines than the planned one where the headline and summary do not fit one. */
  answer?: number;
  /** The height the hero takes above both lists; 0 without one. */
  hero?: number;
  /** One-line notes under the numbers (failures every recording shares). */
  quiet?: number;
  /** The number table's rows as measured on the page; numbers that wrap to fit a narrow column make them taller. */
  measured?: RowHeights | undefined;
}

/** Heights of the number table's rows: its tallest number row and its tallest heading. */
export interface RowHeights {
  metric: number;
  head: number;
}

/** invariant: hero.css gives the hero these heights: heading 24, a lane 36 a recording, caption 20, 12 below. */
export const heroHeight = (sides: number, caption: boolean) => 24 + sides * 36 + (caption ? 20 : 0) + 12;

export interface Fit {
  /** The page scrolls instead: a phone, or a panel too short for one row of each list. Nothing is cut off. */
  scrolls: boolean;
  columns: 1 | 2;
  metrics: number;
  steps: number;
  /** The context line is on the page; off, it is one click away in the details. */
  context: boolean;
}

const rowsIn = (room: number, row: number) => Math.max(0, Math.floor(room / row));

/** The line under a list that is not whole: how many more there are, and the way to them. */
export const ROW_MORE = 24;

const PLANNED: RowHeights = { metric: ROW_METRIC, head: ROW_HEAD };

/** Row heights measured for one panel width and list of numbers. */
export interface MeasuredRows {
  key: string;
  rows: RowHeights;
}

/**
 * What the number rows' heights depend on: the panel width, the recordings and their names, and every row's label and
 * values. A measurement holds only while all of these stay the same.
 */
export function rowsKey(width: number, sides: ReadonlyArray<{ id: string; name: string }>, numbers: readonly MetricRow[]) {
  const values = numbers.map((row) => [row.id, row.label, ...row.cells.map((cell) => `${cell.side}=${cell.text}${cell.change?.text}`)]);
  return JSON.stringify([width, sides.map((side) => [side.id, side.name]), values]);
}

/**
 * The tallest rows seen so far for `key`, a new measurement folded in. Only a new panel width or list of numbers
 * starts over.
 * invariant: never shrinks for the same key, so dropping a tall row cannot bring it back and the plan settles.
 */
export function tallestRows(seen: MeasuredRows | undefined, key: string, next: RowHeights): MeasuredRows {
  if (seen?.key !== key) return { key, rows: next };
  if (next.metric <= seen.rows.metric && next.head <= seen.rows.head) return seen;
  return { key, rows: { metric: Math.max(seen.rows.metric, next.metric), head: Math.max(seen.rows.head, next.head) } };
}

/** The height of `shown` numbers with their headings and, when some are left out, the line that says so. */
function numbersHeight(shown: number, { metrics, live, quiet = 0, measured = PLANNED }: FitInput) {
  // why: one heading for the counted rows, one more once written results follow them.
  const heads = (shown ? measured.head : 0) + (live && shown > live ? measured.head : 0);
  return heads + shown * measured.metric + (shown < metrics ? ROW_MORE : 0) + quiet * ROW_MORE;
}

/** The most numbers `room` holds. */
function metricsIn(room: number, input: FitInput) {
  let shown = input.metrics;
  while (shown > 0 && numbersHeight(shown, input) > room) shown -= 1;
  return shown;
}

function rows(columns: 1 | 2, room: number, input: FitInput) {
  const { steps, measured = PLANNED } = input;
  const stepHead = steps ? ROW_HEAD : 0;
  if (columns === 2)
    return {
      metrics: metricsIn(room, input),
      steps: Math.min(steps, rowsIn(room - stepHead, ROW_STEP)),
    };
  const reserve = stepHead + Math.min(steps, 1) * ROW_STEP;
  let shown = metricsIn(Math.min(room - reserve, Math.max(room * 0.6, measured.head + measured.metric + ROW_MORE)), input);
  const shownSteps = Math.min(steps, rowsIn(room - numbersHeight(shown, input) - stepHead, ROW_STEP));
  // why: a short list of steps leaves room that goes back to the numbers, so the panel has no dead band.
  if (shownSteps === steps) shown = metricsIn(room - stepHead - shownSteps * ROW_STEP, input);
  return { metrics: shown, steps: shownSteps };
}

/** Rows of each list a panel must hold before the context line may keep its place. */
const ROOMY = 3;

/**
 * What the panel shows without scrolling. The answer always stays. The context line stays while everything fits, or
 * while lists too long to fit anyway still get a few rows each; otherwise it folds away first, so a short panel spends
 * its height on what changes. Then each list keeps as many rows as fit, and the caller says how many are not shown.
 * Only when one row of each list cannot fit does the page scroll.
 */
export function planFit(input: FitInput): Fit {
  const { width, height, sides, metrics, steps } = input;
  const all: Fit = { scrolls: true, columns: 1, metrics, steps, context: input.context };
  if (width < SCROLL_WIDTH) return all;
  const columns = width >= TWO_COLUMN_WIDTH + Math.max(0, sides - 2) * SIDE_WIDTH ? 2 : 1;
  const room = height - Math.max(ANSWER, input.answer ?? 0) - PADDING - (input.hero ?? 0);
  if (room < 0) return all;
  const bare = rows(columns, room, input);
  const fits = (metrics === 0 || bare.metrics > 0) && (steps === 0 || bare.steps > 0);
  if (!fits) return all;
  const lined = input.context ? rows(columns, room - CONTEXT, input) : undefined;
  const whole = (plan: { metrics: number; steps: number }) => plan.metrics === metrics && plan.steps === steps;
  const roomy = (plan: { metrics: number; steps: number }) =>
    plan.metrics >= Math.min(metrics, ROOMY) && plan.steps >= Math.min(steps, ROOMY);
  if (lined && (whole(lined) || (!whole(bare) && roomy(lined)))) return { scrolls: false, columns, ...lined, context: true };
  return { scrolls: false, columns, ...bare, context: false };
}

/** The start of the `size` rows on show out of `count`, keeping `current` among them. */
export function windowStart(count: number, size: number, current: number) {
  if (size >= count || current < 0 || size <= 0) return 0;
  // why: the window moves a whole page at a time, so rows never slide under the reader while the recording plays.
  return Math.min(count - size, Math.floor(current / size) * size);
}
