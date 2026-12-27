import type { ReplayBundle } from '../../shared/replay.ts';
import type { FocusMarker } from '../../shared/run-focus.ts';
import { MAX_SUMMARY_LENGTH, type ReviewRunStatus, type ReviewSuite } from '../../shared/review-suite.ts';
import type { ReplayPerson } from '../../shared/people.ts';
import { isTerminal } from '../../suite/lifecycle.ts';
import { replayIdFor } from '../../suite/record.ts';
import { ensureSuite, putRun } from '../../suite/service.ts';
import { replayUrl, suiteUrl, type SuiteConnection } from '../../suite/connection.ts';
import { uploadConfigured } from '../upload.ts';
import type { CheckResult } from './types.ts';

export interface RunSlot {
  readonly runId: string;
  readonly replayId: string;
  readonly skip: boolean;
  readonly existingReplayUrl?: string;
}

export interface SuiteMeta {
  readonly id: string;
  readonly title: string;
  readonly profile?: string;
  readonly source?: string;
  readonly people?: ReplayPerson[];
  readonly summary?: string;
  readonly baseline?: string;
}

export interface UploadConfig {
  readonly uploadUrl?: string;
  readonly serverName?: string;
  readonly headerFile?: string;
  readonly forceLogin?: boolean;
}

export interface RunFinishInput {
  readonly runId: string;
  readonly title: string;
  readonly group: string;
  readonly target: string;
  readonly status: ReviewRunStatus;
  readonly checks: readonly CheckResult[];
  readonly bundle?: ReplayBundle;
  readonly outputDir?: string;
  readonly focus?: FocusMarker[];
  readonly measure?: string;
  readonly measureMs?: number;
  readonly error?: string;
  readonly redact?: (text: string) => string;
}

/** The parts of a suite that decide a run's slot. */
export interface SuiteRuns {
  readonly id: string;
  readonly runs: ReadonlyArray<{ readonly id: string; readonly status: ReviewRunStatus; readonly replayId?: string }>;
}

/**
 * Chooses the run id in `suite` for a case/side: reuses the exact same run when absent or still running, skips an
 * already-passed run unless retrying, and allocates the next attempt id inside the same suite when a prior attempt is
 * already terminal on the server (the server keeps terminal runs immutable).
 */
export function resolveRunSlot(suite: SuiteRuns, baseRunId: string, options: { readonly retry: boolean }): RunSlot {
  const existing = suite.runs.find((run) => run.id === baseRunId);
  if (!existing || !isTerminal(existing.status)) {
    return { runId: baseRunId, replayId: replayIdFor(suite.id, baseRunId), skip: false };
  }
  if (existing.status === 'passed' && existing.replayId && !options.retry) {
    return { runId: baseRunId, replayId: existing.replayId, skip: true };
  }
  let attempt = 2;
  while (attempt < 100) {
    const candidate = `${baseRunId}-${attempt}`;
    const stored = suite.runs.find((run) => run.id === candidate);
    if (!stored || !isTerminal(stored.status)) {
      return { runId: candidate, replayId: replayIdFor(suite.id, candidate), skip: false };
    }
    attempt += 1;
  }
  throw new Error(`too many retry attempts for run ${baseRunId} in suite ${suite.id}`);
}

/** Formats check results into the plain-text run summary shown in the suite viewer. */
export function formatRunSummary(checks: readonly CheckResult[], error?: string, redact?: (text: string) => string): string | undefined {
  const lines: string[] = [];
  if (error) lines.push(`Error: ${error}`);
  for (const check of checks) {
    const mark = check.pass ? 'PASS' : 'FAIL';
    const actual = check.actual === undefined ? '' : ` (actual ${String(check.actual)}, expected ${check.expected})`;
    const detail = !check.pass && check.detail ? `: ${check.detail}` : '';
    lines.push(`- ${mark} ${check.label}${actual}${detail}`);
  }
  const raw = lines.join('\n').trim();
  if (!raw) return undefined;
  const clean = redact ? redact(raw) : raw;
  return clean.slice(0, MAX_SUMMARY_LENGTH);
}

/**
 * Coordinates suite registration, replay uploads and run status updates across concurrent cases without racing on
 * suite mutations. Always targets the same suite id on re-runs.
 */
export class SuiteSync {
  private readonly connection: SuiteConnection;
  private readonly meta: SuiteMeta;
  private readonly upload: UploadConfig;
  private readonly now: () => Date;
  private suite: ReviewSuite | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  private forceLoginNext: boolean;

  constructor(connection: SuiteConnection, meta: SuiteMeta, upload: UploadConfig = {}, now: () => Date = () => new Date()) {
    this.connection = connection;
    this.meta = meta;
    this.upload = upload;
    this.forceLoginNext = upload.forceLogin === true;
    this.now = now;
  }

  get url(): string {
    return suiteUrl(this.connection.server, this.meta.id);
  }

  /** Returns all distinct target/side names already recorded on the registered suite (baseline and existing runs). */
  knownTargets(): string[] {
    if (!this.suite) return [];
    const targets = new Set<string>();
    if (this.suite.baseline) targets.add(this.suite.baseline);
    for (const run of this.suite.runs) {
      if (run.target) targets.add(run.target);
    }
    return [...targets];
  }

  private serialized<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => null);
    return run;
  }

  register(): Promise<ReviewSuite> {
    return this.serialized(async () => {
      const ensured = await ensureSuite(this.connection.api, this.meta, this.now);
      this.suite = ensured.suite;
      return ensured.suite;
    });
  }

  beginRun(input: {
    readonly baseRunId: string;
    readonly title: string;
    readonly group: string;
    readonly target: string;
    readonly retry: boolean;
  }): Promise<RunSlot> {
    return this.serialized(async () => {
      const current = this.suite ?? (await ensureSuite(this.connection.api, this.meta, this.now)).suite;
      const slot = resolveRunSlot(current, input.baseRunId, { retry: input.retry });
      if (slot.skip) {
        return {
          ...slot,
          existingReplayUrl: replayUrl(this.connection.server, this.meta.id, slot.replayId),
        };
      }
      const updated = await putRun(
        this.connection.api,
        current,
        { id: slot.runId, title: input.title, group: input.group, target: input.target, status: 'running' },
        this.now,
      );
      this.suite = updated.suite;
      return slot;
    });
  }

  /** Uploads the run's replay unless the run already has it, and returns its viewer link. */
  private async uploadReplay(current: ReviewSuite, runId: string, bundle: ReplayBundle, outputDir: string): Promise<string> {
    if (current.runs.find((run) => run.id === runId)?.replayId === bundle.meta.id) {
      return replayUrl(this.connection.server, this.meta.id, bundle.meta.id);
    }
    const forceLogin = this.forceLoginNext;
    this.forceLoginNext = false;
    const { forceLogin: _initial, ...upload } = this.upload;
    const uploaded = await uploadConfigured(bundle, outputDir, { ...upload, ...(forceLogin ? { forceLogin: true } : {}) });
    return uploaded.url;
  }

  finishRun(input: RunFinishInput): Promise<{ readonly replayUrl?: string }> {
    return this.serialized(async () => {
      const current = this.suite;
      if (!current) throw new Error(`suite ${this.meta.id} is not registered`);
      const uploadedUrl =
        input.bundle && input.outputDir ? await this.uploadReplay(current, input.runId, input.bundle, input.outputDir) : undefined;
      const summary = formatRunSummary(input.checks, input.error, input.redact);
      const updated = await putRun(
        this.connection.api,
        current,
        {
          id: input.runId,
          title: input.title,
          group: input.group,
          target: input.target,
          status: input.status,
          ...(summary ? { summary } : {}),
          ...(input.focus?.length ? { focus: input.focus } : {}),
          ...(input.measure ? { measure: input.measure } : {}),
          ...(input.measureMs === undefined ? {} : { measureMs: input.measureMs }),
        },
        this.now,
      );
      this.suite = updated.suite;
      return uploadedUrl ? { replayUrl: uploadedUrl } : {};
    });
  }
}
