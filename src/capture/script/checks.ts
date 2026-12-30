import type { Locator } from 'playwright-core';

import type { CaptureNetwork } from '../../shared/capture-profile.ts';
import { type FocusMarker, networkMatcher } from '../../shared/run-focus.ts';
import { isRecord } from '../../shared/validate.ts';
import type {
  CaseExpect,
  CheckResult,
  CountExpectation,
  CountRange,
  RequestCheckOptions,
  SideVerdict,
  TextCheckOptions,
  TimingCheckOptions,
} from './types.ts';
import { until } from './waits.ts';

/** The parts of a recorded bundle the checks read; a full ReplayBundle fits. */
export interface CheckedBundle {
  readonly meta: { readonly duration: number; readonly captured?: { readonly network?: CaptureNetwork } };
  readonly steps: readonly { readonly label: string; readonly at: number }[];
  readonly network: readonly { readonly method: string; readonly url: string; readonly at: number }[];
}

export interface PendingRequestCheck {
  readonly kind: 'requests';
  readonly pattern: string;
  readonly from?: string;
  readonly to?: string;
  readonly label: string;
  readonly expected: CountExpectation;
}

export interface PendingTimingCheck {
  readonly kind: 'timing';
  readonly fromStep: string;
  readonly toStep: string;
  readonly max: number;
  readonly min?: number;
  readonly label: string;
}

export type PendingBundleCheck = PendingRequestCheck | PendingTimingCheck;

export interface StepEndMark {
  readonly label: string;
  readonly at: number;
  readonly startAt?: number;
  readonly endAt?: number;
  readonly barrierWaitMs?: number;
}

export interface CaseExpectOptions {
  readonly ownsPage?: (page: unknown) => boolean;
}

interface LocatorLike {
  textContent(options?: { timeout?: number }): Promise<string | null>;
  page(): unknown;
  evaluate: (...args: never[]) => unknown;
  waitFor: (...args: never[]) => unknown;
}

function isLocatorLike(value: unknown): value is LocatorLike {
  return (
    isRecord(value) &&
    typeof value.textContent === 'function' &&
    typeof value.page === 'function' &&
    typeof value.evaluate === 'function' &&
    typeof value.waitFor === 'function'
  );
}

function assertOwnedLocator(locator: unknown, ownsPage?: (page: unknown) => boolean): LocatorLike {
  if (!isLocatorLike(locator)) {
    throw new Error('expect.text requires a Playwright Locator (e.g. page.locator(...))');
  }
  const owner = locator.page();
  if (!isRecord(owner) || (ownsPage && !ownsPage(owner))) {
    throw new Error('expect.text locator must belong to a page owned by this case');
  }
  return locator;
}

export interface CaseExpectController {
  readonly expect: CaseExpect;
  getLiveResults(): CheckResult[];
  getPending(): PendingBundleCheck[];
}

function assertNonNegativeInt(value: unknown, where: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`${where} must be a non-negative integer`);
  }
  return value;
}

function normalizeCountExpectation(expected: CountExpectation): CountExpectation {
  if (typeof expected === 'number') return assertNonNegativeInt(expected, 'count');
  if (!isRecord(expected)) throw new Error('count expectation must be a number or { min, max }');
  const range: { min?: number; max?: number } = {};
  if (expected.min !== undefined) range.min = assertNonNegativeInt(expected.min, 'count.min');
  if (expected.max !== undefined) range.max = assertNonNegativeInt(expected.max, 'count.max');
  if (range.min === undefined && range.max === undefined) {
    throw new Error('count range must specify min, max, or both');
  }
  if (range.min !== undefined && range.max !== undefined && range.min > range.max) {
    throw new Error(`count.min (${range.min}) cannot exceed count.max (${range.max})`);
  }
  return range;
}

function formatCountExpectation(expected: CountExpectation): string {
  if (typeof expected === 'number') return String(expected);
  const parts: string[] = [];
  if (expected.min !== undefined) parts.push(`>= ${expected.min}`);
  if (expected.max !== undefined) parts.push(`<= ${expected.max}`);
  return parts.join(' and ');
}

function matchesCount(actual: number, expected: CountExpectation): boolean {
  if (typeof expected === 'number') return actual === expected;
  const range: CountRange = expected;
  return (range.min === undefined || actual >= range.min) && (range.max === undefined || actual <= range.max);
}

function matchesText(actual: string, expected: string | RegExp, exact: boolean): boolean {
  if (expected instanceof RegExp) return expected.test(actual);
  return exact ? actual.trim() === expected.trim() : actual.includes(expected);
}

/** The caller's label when it has text, else the default. */
function labelOr(label: string | undefined, fallback: () => string): string {
  const trimmed = label?.trim();
  if (trimmed) return trimmed;
  return fallback();
}

function defaultRequestLabel(pattern: string, options: RequestCheckOptions): string {
  const from = options.from ? ` from "${options.from}"` : '';
  const to = options.to ? ` to "${options.to}"` : '';
  return `${pattern}${from}${to}`;
}

function defaultTimingLabel(fromStep: string, toStep: string): string {
  return fromStep === toStep ? `timing "${fromStep}"` : `timing "${fromStep}" to "${toStep}"`;
}

function formatExpectedTiming(max: number, min: number | undefined): string {
  return min === undefined ? `<= ${max} ms` : `${min} to ${max} ms`;
}

/** Creates the per-side `expect` API that collects live DOM assertions and post-capture network/timing checks. */
export function createCaseExpect(options: CaseExpectOptions = {}): CaseExpectController {
  const live: CheckResult[] = [];
  const pending: PendingBundleCheck[] = [];

  const expect: CaseExpect = {
    requests(pattern: string, requestOptions: RequestCheckOptions = {}) {
      const trimmed = pattern.trim();
      if (!trimmed) throw new Error('expect.requests pattern must be non-empty');
      return {
        count(expected: CountExpectation) {
          const normalized = normalizeCountExpectation(expected);
          pending.push({
            kind: 'requests',
            pattern: trimmed,
            label: labelOr(requestOptions.label, () => defaultRequestLabel(trimmed, requestOptions)),
            expected: normalized,
            ...(requestOptions.from ? { from: requestOptions.from } : {}),
            ...(requestOptions.to ? { to: requestOptions.to } : {}),
          });
        },
      };
    },

    async text(locator: Locator, expected: string | RegExp, textOptions: TextCheckOptions = {}) {
      const checked = assertOwnedLocator(locator, options.ownsPage);
      const exact = textOptions.exact === true;
      const timeout = textOptions.timeout ?? 5000;
      const expectedText = expected instanceof RegExp ? expected.toString() : expected;
      const label = labelOr(textOptions.label, () => `text matches ${expectedText}`);
      let lastActual: string | null = null;
      let passed = false;
      const readText = async () => {
        const text = await checked.textContent({ timeout: Math.min(1000, Math.max(100, timeout)) });
        lastActual = text;
        return text !== null && matchesText(text, expected, exact);
      };
      try {
        if (timeout <= 0) passed = await readText();
        else passed = await until(readText, { timeout, interval: 50, message: label });
      } catch {
        passed = false;
      }
      live.push({
        kind: 'text',
        label,
        pass: passed,
        actual: lastActual,
        expected: expectedText,
        ...(passed ? {} : { detail: `expected ${expectedText}, got ${lastActual === null ? 'null' : JSON.stringify(lastActual)}` }),
      });
    },

    timing(fromStep: string, toStep: string, timingOptions: TimingCheckOptions) {
      if (!fromStep.trim() || !toStep.trim()) throw new Error('expect.timing requires non-empty step labels');
      if (!Number.isFinite(timingOptions.max) || timingOptions.max < 0) {
        throw new Error('expect.timing max must be a non-negative number');
      }
      if (
        timingOptions.min !== undefined &&
        (!Number.isFinite(timingOptions.min) || timingOptions.min < 0 || timingOptions.min > timingOptions.max)
      ) {
        throw new Error('expect.timing min must be a non-negative number no greater than max');
      }
      pending.push({
        kind: 'timing',
        fromStep,
        toStep,
        max: timingOptions.max,
        label: labelOr(timingOptions.label, () => defaultTimingLabel(fromStep, toStep)),
        ...(timingOptions.min === undefined ? {} : { min: timingOptions.min }),
      });
    },
  };

  return {
    expect,
    getLiveResults: () => [...live],
    getPending: () => [...pending],
  };
}

function resolveRequestUpperBound(
  bundle: CheckedBundle,
  steps: readonly { readonly label: string; readonly at: number }[],
  check: PendingRequestCheck,
  stepEnds: readonly StepEndMark[],
): { readonly at: number; readonly inclusive: boolean } | undefined {
  if (!check.to) return undefined;
  if (check.from && check.from === check.to) {
    const endMark = stepEnds.find((mark) => mark.label === check.from);
    if (endMark) return { at: endMark.at, inclusive: true };
    const fromIndex = steps.findIndex((step) => step.label === check.from);
    const nextStep = fromIndex >= 0 ? steps[fromIndex + 1] : undefined;
    if (nextStep) return { at: nextStep.at, inclusive: false };
    return { at: bundle.meta.duration, inclusive: true };
  }
  const toStep = steps.find((step) => step.label === check.to);
  return toStep ? { at: toStep.at, inclusive: false } : undefined;
}

function failedRequestCheck(check: PendingRequestCheck, expected: string, detail: string, actual?: number): CheckResult {
  return {
    kind: 'requests',
    label: check.label,
    pass: false,
    ...(actual === undefined ? {} : { actual }),
    expected,
    detail,
    pattern: check.pattern,
    ...(check.from ? { fromStep: check.from } : {}),
    ...(check.to ? { toStep: check.to } : {}),
  };
}

type RequestWindow =
  | { readonly ok: false; readonly detail: string }
  | {
      readonly ok: true;
      readonly lowerAt?: number;
      readonly upper?: { readonly at: number; readonly inclusive: boolean };
    };

type SortedStep = { readonly label: string; readonly at: number };

/** Index and step for `label` in the sorted steps, or index -1 when absent or no label was given. */
function findStep(steps: readonly SortedStep[], label: string | undefined): { readonly index: number; readonly step?: SortedStep } {
  const index = label ? steps.findIndex((step) => step.label === label) : -1;
  const step = index >= 0 ? steps[index] : undefined;
  return step ? { index, step } : { index: -1 };
}

function missingStep(check: PendingRequestCheck, from: { readonly step?: SortedStep }, to: { readonly step?: SortedStep }) {
  if (check.from && !from.step) return `step "${check.from}" was not recorded`;
  if (check.to && !to.step) return `step "${check.to}" was not recorded`;
  return undefined;
}

function resolveRequestWindow(bundle: CheckedBundle, check: PendingRequestCheck, stepEnds: readonly StepEndMark[]): RequestWindow {
  const steps = bundle.steps.toSorted((a, b) => a.at - b.at);
  const from = findStep(steps, check.from);
  const to = findStep(steps, check.to);
  const missing = missingStep(check, from, to);
  if (missing) return { ok: false, detail: missing };
  const upper = resolveRequestUpperBound(bundle, steps, check, stepEnds);
  const fromStep = from.step;
  const inverted =
    fromStep !== undefined &&
    upper !== undefined &&
    (upper.at < fromStep.at || (check.from !== check.to && to.index >= 0 && to.index < from.index));
  if (inverted) return { ok: false, detail: `step "${check.to}" occurred before "${check.from}"` };
  return { ok: true, ...(fromStep ? { lowerAt: fromStep.at } : {}), ...(upper ? { upper } : {}) };
}

function evaluateRequestCheck(bundle: CheckedBundle, check: PendingRequestCheck, stepEnds: readonly StepEndMark[]): CheckResult {
  const expected = formatCountExpectation(check.expected);
  if (bundle.meta.captured?.network === 'off') {
    return failedRequestCheck(check, expected, 'network capture is off (--network off); cannot verify expect.requests checks');
  }
  const window = resolveRequestWindow(bundle, check, stepEnds);
  if (!window.ok) return failedRequestCheck(check, expected, window.detail, 0);

  const matcher = networkMatcher(check.pattern);
  const actual = bundle.network.filter((entry) => {
    if (window.lowerAt !== undefined && entry.at < window.lowerAt) return false;
    if (window.upper && (window.upper.inclusive ? entry.at > window.upper.at : entry.at >= window.upper.at)) return false;
    return matcher({ method: entry.method, url: entry.url });
  }).length;
  const pass = matchesCount(actual, check.expected);
  return {
    kind: 'requests',
    label: check.label,
    pass,
    actual,
    expected,
    ...(pass ? {} : { detail: `expected ${expected} matching requests, got ${actual}` }),
    pattern: check.pattern,
    ...(check.from ? { fromStep: check.from } : {}),
    ...(check.to ? { toStep: check.to } : {}),
  };
}

function barrierWaitBetween(
  steps: readonly { readonly label: string; readonly at: number }[],
  startIndex: number,
  endIndex: number,
  stepEnds: readonly StepEndMark[],
): number {
  let total = 0;
  for (let index = startIndex + 1; index <= endIndex; index += 1) {
    const label = steps[index]?.label;
    if (!label) continue;
    total += stepEnds.find((mark) => mark.label === label)?.barrierWaitMs ?? 0;
  }
  return total;
}

type TimingWindow =
  | { readonly ok: false; readonly detail: string }
  | { readonly ok: true; readonly startAt: number; readonly endAt: number; readonly barrierWait: number };

function sameStepTimingWindow(
  bundle: CheckedBundle,
  check: PendingTimingCheck,
  steps: readonly SortedStep[],
  startIndex: number,
  startAt: number,
  startMark: StepEndMark | undefined,
): TimingWindow {
  const endAt = startMark?.endAt ?? startMark?.at ?? steps[startIndex + 1]?.at ?? bundle.meta.duration;
  if (endAt < startAt) return { ok: false, detail: `step "${check.toStep}" occurred before "${check.fromStep}"` };
  return { ok: true, startAt, endAt, barrierWait: 0 };
}

function resolveTimingWindow(bundle: CheckedBundle, check: PendingTimingCheck, stepEnds: readonly StepEndMark[]): TimingWindow {
  const steps = bundle.steps.toSorted((a, b) => a.at - b.at);
  const start = findStep(steps, check.fromStep);
  if (!start.step) return { ok: false, detail: `step "${check.fromStep}" was not recorded` };

  const startMark = stepEnds.find((mark) => mark.label === check.fromStep);
  const startAt = startMark?.startAt ?? start.step.at;
  if (check.fromStep === check.toStep) return sameStepTimingWindow(bundle, check, steps, start.index, startAt, startMark);

  const end = findStep(steps, check.toStep);
  if (!end.step) return { ok: false, detail: `step "${check.toStep}" was not recorded` };
  const endAt = stepEnds.find((mark) => mark.label === check.toStep)?.startAt ?? end.step.at;
  if (endAt < startAt || end.index < start.index) {
    return { ok: false, detail: `step "${check.toStep}" occurred before "${check.fromStep}"` };
  }
  return { ok: true, startAt, endAt, barrierWait: barrierWaitBetween(steps, start.index, end.index, stepEnds) };
}

function evaluateTimingCheck(bundle: CheckedBundle, check: PendingTimingCheck, stepEnds: readonly StepEndMark[]): CheckResult {
  const expected = formatExpectedTiming(check.max, check.min);
  const meta = { fromStep: check.fromStep, toStep: check.toStep };
  const window = resolveTimingWindow(bundle, check, stepEnds);
  if (!window.ok) return { kind: 'timing', label: check.label, pass: false, expected, detail: window.detail, ...meta };

  const elapsed = Math.max(0, Math.round(window.endAt - window.startAt - window.barrierWait));
  const pass = elapsed <= check.max && (check.min === undefined || elapsed >= check.min);
  return {
    kind: 'timing',
    label: check.label,
    pass,
    actual: elapsed,
    expected,
    ...(pass ? {} : { detail: `took ${elapsed} ms, expected ${expected}` }),
    ...meta,
  };
}

/** Evaluates all post-recording checks (network counts using the viewer's shared matcher, and step timings). */
export function evaluateBundleChecks(
  bundle: CheckedBundle,
  pending: readonly PendingBundleCheck[],
  stepEnds: readonly StepEndMark[] = [],
): CheckResult[] {
  return pending.map((check) =>
    check.kind === 'requests' ? evaluateRequestCheck(bundle, check, stepEnds) : evaluateTimingCheck(bundle, check, stepEnds),
  );
}

/** Converts request checks into viewer Focus markers so checked requests are highlighted on uploaded suite runs. */
export function focusMarkersFromChecks(pending: readonly PendingBundleCheck[]): FocusMarker[] {
  const seen = new Set<string>();
  const markers: FocusMarker[] = [];
  for (const check of pending) {
    if (check.kind !== 'requests' || seen.has(check.pattern)) continue;
    seen.add(check.pattern);
    markers.push({ panel: 'network', match: check.pattern, note: check.label.slice(0, 200) });
  }
  return markers;
}

/** Extracts the first evaluated timing check as the suite run's comparison headline measurement. */
export function measureFromChecks(results: readonly CheckResult[]): { readonly measure: string; readonly measureMs: number } | undefined {
  const first = results.find((result) => result.kind === 'timing' && typeof result.actual === 'number' && result.toStep);
  if (!first || typeof first.actual !== 'number' || !first.toStep) return undefined;
  return { measure: first.toStep, measureMs: first.actual };
}

/**
 * Computes a side's pass or fail verdict solely from check results and uncaught execution errors.
 * A run with zero executed checks fails so pass always requires at least one verified check.
 */
export function computeVerdict(
  checks: readonly CheckResult[],
  error?: string,
): { readonly verdict: SideVerdict; readonly reason?: string } {
  if (error) return { verdict: 'failed', reason: error };
  if (checks.length === 0) return { verdict: 'failed', reason: 'no checks were executed; add at least one expect.* check' };
  const failures = checks.filter((check) => !check.pass);
  if (failures.length > 0) {
    const reason = failures.map((check) => `${check.label}: ${check.detail ?? `expected ${check.expected}`}`).join('; ');
    return { verdict: 'failed', reason };
  }
  return { verdict: 'passed' };
}
