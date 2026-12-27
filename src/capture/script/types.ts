import type { BrowserContext, Page } from 'playwright-core';

import type { CaptureNetwork } from '../../shared/capture-profile.ts';
import type { ReplayPerson } from '../../shared/people.ts';
import type { ReplaySourceInput } from '../../shared/context.ts';
import type { RecorderPrivacyMode } from '../../recorder/types.ts';

/** Bounds for a count check: at least one of `min` or `max` must be set. */
export interface CountRange {
  readonly min?: number;
  readonly max?: number;
}

export type CountExpectation = number | CountRange;

export interface RequestCheckOptions {
  readonly from?: string;
  readonly to?: string;
  readonly label?: string;
}

export interface TimingCheckOptions {
  readonly max: number;
  readonly min?: number;
  readonly label?: string;
}

export interface TextCheckOptions {
  readonly exact?: boolean;
  readonly timeout?: number;
  readonly label?: string;
}

export interface UntilOptions {
  readonly timeout?: number;
  readonly interval?: number;
  readonly message?: string;
}

export interface SessionOptions {
  readonly state?: string;
  readonly viewport?: { readonly width: number; readonly height: number };
}

/** Structural subset of Playwright's Locator used by `expect.text`, so both real locators and test doubles fit. */
export interface TextLocator {
  textContent(options?: { timeout?: number }): Promise<string | null>;
}

/** A separate browser context (for example a second signed-in user) outside the primary recording track. */
export interface SecondarySession {
  readonly name: string;
  readonly page: Page;
  readonly context: BrowserContext;
  open(pathOrUrl: string): Promise<void>;
  until<T>(fn: () => T | Promise<T>, options?: UntilOptions): Promise<Exclude<T, false | null | undefined | 0 | ''>>;
  close(): Promise<void>;
}

export interface RequestCheckBuilder {
  count(expected: CountExpectation): void;
}

/** Declarative checks that determine a run's pass or fail verdict. */
export interface CaseExpect {
  requests(pattern: string, options?: RequestCheckOptions): RequestCheckBuilder;
  text(locator: TextLocator, expected: string | RegExp, options?: TextCheckOptions): Promise<void>;
  timing(fromStep: string, toStep: string, options: TimingCheckOptions): void;
}

export interface SetupContext {
  readonly side: string;
  readonly origin: string;
  readonly page: Page;
  readonly helpers: Readonly<Record<string, unknown>>;
  open(pathOrUrl: string): Promise<void>;
  until<T>(fn: () => T | Promise<T>, options?: UntilOptions): Promise<Exclude<T, false | null | undefined | 0 | ''>>;
  session(name: string, options?: SessionOptions): Promise<SecondarySession>;
}

export interface CaseContext extends SetupContext {
  readonly data: unknown;
  step<T>(label: string, fn: () => Promise<T>): Promise<T>;
  shot(name: string): Promise<void>;
  readonly expect: CaseExpect;
}

export interface CleanupContext extends SetupContext {
  readonly data: unknown;
}

export interface RecordingCase {
  readonly id: string;
  readonly title: string;
  /** When true, this case runs alone so parallel browser work cannot skew timings. */
  readonly timing?: boolean;
  readonly viewport?: { readonly width: number; readonly height: number } | string;
  setup?(ctx: SetupContext): Promise<unknown>;
  run(ctx: CaseContext): Promise<void>;
  cleanup?(ctx: CleanupContext): Promise<void>;
}

export interface RecordingSpec {
  readonly id?: string;
  readonly title: string;
  readonly sides?: Readonly<Record<string, string>>;
  readonly baseline?: string;
  readonly profile?: string;
  readonly source?: string;
  readonly summary?: string;
  readonly cases: readonly RecordingCase[];
}

export type CheckKind = 'requests' | 'text' | 'timing';

export interface CheckResult {
  readonly kind: CheckKind;
  readonly label: string;
  readonly pass: boolean;
  readonly actual?: string | number | null;
  readonly expected: string;
  readonly detail?: string;
  readonly pattern?: string;
  readonly fromStep?: string;
  readonly toStep?: string;
}

export type SideVerdict = 'passed' | 'failed';

export interface SideRunResult {
  readonly side: string;
  readonly origin: string;
  readonly verdict: SideVerdict;
  readonly skipped?: boolean;
  readonly replayId?: string;
  readonly replayPath?: string;
  readonly replayUrl?: string;
  readonly duration?: number;
  readonly steps: number;
  readonly checks: readonly CheckResult[];
  readonly warnings: readonly string[];
  readonly error?: string;
}

export interface CaseRunResult {
  readonly id: string;
  readonly title: string;
  readonly timing: boolean;
  readonly verdict: SideVerdict;
  readonly sides: readonly SideRunResult[];
  readonly error?: string;
}

export interface RunScriptResult {
  readonly success: boolean;
  readonly title: string;
  readonly suite?: { readonly id: string; readonly url?: string };
  readonly sides: readonly string[];
  readonly output: string;
  readonly cases: readonly CaseRunResult[];
  readonly warnings: readonly string[];
}

export interface SideTarget {
  readonly name: string;
  readonly origin: string;
}

export interface RunScriptOptions {
  readonly scriptPath: string;
  readonly sideSelection?: readonly string[];
  readonly explicitSides: readonly SideTarget[];
  readonly origins: Readonly<Record<string, string>>;
  readonly only: readonly string[];
  readonly suiteId?: string;
  readonly defaultState?: string;
  readonly sessionStates: Readonly<Record<string, string>>;
  readonly output?: string;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly privacy?: RecorderPrivacyMode;
  readonly hide: readonly string[];
  readonly network?: CaptureNetwork;
  readonly performance?: boolean;
  readonly video: boolean;
  readonly headed: boolean;
  readonly concurrency: number;
  readonly configFile?: string;
  readonly profile?: string;
  readonly sources: readonly ReplaySourceInput[];
  readonly tags: readonly string[];
  readonly people: readonly ReplayPerson[];
  readonly upload: boolean;
  readonly uploadUrl?: string;
  readonly serverName?: string;
  readonly headerFile?: string;
  readonly login: boolean;
  readonly rerecord: boolean;
  readonly helpersName?: string;
  readonly json: boolean;
}
