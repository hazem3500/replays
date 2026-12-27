/** The parts of a recorded bundle the checks read; a full ReplayBundle fits. */
export interface CheckedBundle {
  readonly meta: { readonly duration: number };
  readonly steps: readonly { readonly label: string; readonly at: number }[];
  readonly network: readonly { readonly method: string; readonly url: string; readonly at: number }[];
}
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
  TextLocator,
  TimingCheckOptions,
} from './types.ts';
import { until } from './waits.ts';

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
  return trimmed ? trimmed : fallback();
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
export function createCaseExpect(): CaseExpectController {
  const live: CheckResult[] = [];
  const pending: PendingBundleCheck[] = [];

  const expect: CaseExpect = {
    requests(pattern: string, options: RequestCheckOptions = {}) {
      const trimmed = pattern.trim();
      if (!trimmed) throw new Error('expect.requests pattern must be non-empty');
      return {
        count(expected: CountExpectation) {
          const normalized = normalizeCountExpectation(expected);
          pending.push({
            kind: 'requests',
            pattern: trimmed,
            label: labelOr(options.label, () => defaultRequestLabel(trimmed, options)),
            expected: normalized,
            ...(options.from ? { from: options.from } : {}),
            ...(options.to ? { to: options.to } : {}),
          });
        },
      };
    },

    async text(locator: TextLocator, expected: string | RegExp, options: TextCheckOptions = {}) {
      const exact = options.exact === true;
      const timeout = options.timeout ?? 5000;
      const expectedText = expected instanceof RegExp ? expected.toString() : expected;
      const label = labelOr(options.label, () => `text matches ${expectedText}`);
      let lastActual: string | null = null;
      let passed = false;
      const readText = async () => {
        const text = await locator.textContent({ timeout: Math.min(1000, Math.max(100, timeout)) });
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

    timing(fromStep: string, toStep: string, options: TimingCheckOptions) {
      if (!fromStep.trim() || !toStep.trim()) throw new Error('expect.timing requires non-empty step labels');
      if (!Number.isFinite(options.max) || options.max < 0) throw new Error('expect.timing max must be a non-negative number');
      if (options.min !== undefined && (!Number.isFinite(options.min) || options.min < 0 || options.min > options.max)) {
        throw new Error('expect.timing min must be a non-negative number no greater than max');
      }
      pending.push({
        kind: 'timing',
        fromStep,
        toStep,
        max: options.max,
        label: labelOr(options.label, () => defaultTimingLabel(fromStep, toStep)),
        ...(options.min === undefined ? {} : { min: options.min }),
      });
    },
  };

  return {
    expect,
    getLiveResults: () => [...live],
    getPending: () => [...pending],
  };
}

function evaluateRequestCheck(bundle: CheckedBundle, check: PendingRequestCheck): CheckResult {
  const steps = bundle.steps.toSorted((a, b) => a.at - b.at);
  const fromStep = check.from ? steps.find((step) => step.label === check.from) : undefined;
  const toStep = check.to ? steps.find((step) => step.label === check.to) : undefined;
  const expected = formatCountExpectation(check.expected);
  const meta = {
    pattern: check.pattern,
    ...(check.from ? { fromStep: check.from } : {}),
    ...(check.to ? { toStep: check.to } : {}),
  };
  if (check.from && !fromStep) {
    return {
      kind: 'requests',
      label: check.label,
      pass: false,
      actual: 0,
      expected,
      detail: `step "${check.from}" was not recorded`,
      ...meta,
    };
  }
  if (check.to && !toStep) {
    return {
      kind: 'requests',
      label: check.label,
      pass: false,
      actual: 0,
      expected,
      detail: `step "${check.to}" was not recorded`,
      ...meta,
    };
  }
  const matcher = networkMatcher(check.pattern);
  const actual = bundle.network.filter((entry) => {
    if (fromStep && entry.at < fromStep.at) return false;
    if (toStep && entry.at >= toStep.at) return false;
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
    ...meta,
  };
}

function evaluateTimingCheck(bundle: CheckedBundle, check: PendingTimingCheck, stepEnds: readonly StepEndMark[]): CheckResult {
  const steps = bundle.steps.toSorted((a, b) => a.at - b.at);
  const startIndex = steps.findIndex((step) => step.label === check.fromStep);
  const startStep = startIndex >= 0 ? steps[startIndex] : undefined;
  const expected = formatExpectedTiming(check.max, check.min);
  const meta = { fromStep: check.fromStep, toStep: check.toStep };
  if (!startStep) {
    return { kind: 'timing', label: check.label, pass: false, expected, detail: `step "${check.fromStep}" was not recorded`, ...meta };
  }
  let endAt: number | undefined;
  if (check.fromStep === check.toStep) {
    endAt = stepEnds.find((mark) => mark.label === check.fromStep)?.at ?? steps[startIndex + 1]?.at ?? bundle.meta.duration;
  } else {
    const endStep = steps.find((step) => step.label === check.toStep);
    if (!endStep) {
      return { kind: 'timing', label: check.label, pass: false, expected, detail: `step "${check.toStep}" was not recorded`, ...meta };
    }
    endAt = endStep.at;
  }
  if (endAt < startStep.at) {
    return {
      kind: 'timing',
      label: check.label,
      pass: false,
      expected,
      detail: `step "${check.toStep}" occurred before "${check.fromStep}"`,
      ...meta,
    };
  }
  const elapsed = Math.round(endAt - startStep.at);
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
    check.kind === 'requests' ? evaluateRequestCheck(bundle, check) : evaluateTimingCheck(bundle, check, stepEnds),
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
