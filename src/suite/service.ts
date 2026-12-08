import { ReviewSuiteHttpError, type ReviewSuiteApi } from '../capture/review-suite.ts';
import type { ReplayPerson } from '../shared/people.ts';
import {
  assertSummary,
  type ReviewRunRegistration,
  type ReviewRunStatus,
  type ReviewSuite,
  type ReviewSuiteRegistration,
  type ReviewSuiteRun,
} from '../shared/review-suite.ts';
import type { OverviewSpec } from '../shared/overview.ts';
import type { FocusMarker } from '../shared/run-focus.ts';
import { SourceProviders } from '../shared/source-providers.ts';
import { assertTransition, isTerminal, nextSequence } from './lifecycle.ts';

export interface SuiteInput {
  id: string;
  title: string;
  profile?: string | undefined;
  source?: string | undefined;
  people?: ReplayPerson[] | undefined;
  summary?: string | undefined;
  baseline?: string | undefined;
  createdAt?: string | undefined;
}

export interface EnsuredSuite {
  suite: ReviewSuite;
  /** False when the server already had this suite and the call matched it. */
  created: boolean;
}

function registrationOf(input: SuiteInput, createdAt: string): ReviewSuiteRegistration {
  if (input.summary !== undefined) assertSummary(input.summary, 'summary');
  return {
    version: 1,
    id: input.id,
    title: input.title,
    createdAt,
    ...(input.source ? { subject: new SourceProviders().parse(input.source) } : {}),
    ...(input.profile ? { profile: input.profile } : {}),
    ...(input.people?.length ? { people: input.people } : {}),
    ...(input.summary ? { summary: input.summary } : {}),
    ...(input.baseline ? { baseline: input.baseline } : {}),
  };
}

/**
 * Registers the suite. The server answers 409 for the same id with another identity (title, source, profile or creation
 * time), so a repeat call has to reuse the stored creation time; when the stored suite matches what was asked for, that
 * is success, and any people or summary given replace the stored ones.
 */
export async function ensureSuite(api: ReviewSuiteApi, input: SuiteInput, now: () => Date = () => new Date()): Promise<EnsuredSuite> {
  try {
    const suite = await api.registerSuite(registrationOf(input, input.createdAt ?? now().toISOString()));
    return { suite, created: true };
  } catch (error) {
    if (!(error instanceof ReviewSuiteHttpError) || error.status !== 409) throw error;
    const existing = await api.getSuite(input.id);
    if (!existing) throw error;
    try {
      return { suite: await api.registerSuite(registrationOf(input, existing.createdAt)), created: false };
    } catch (retry) {
      if (retry instanceof ReviewSuiteHttpError && retry.status === 409)
        throw new Error(
          `suite ${input.id} already exists with a different title, source or profile (${existing.title}); choose another --id, or repeat the original options`,
          { cause: retry },
        );
      throw retry;
    }
  }
}

async function loadSuite(api: ReviewSuiteApi, id: string): Promise<ReviewSuite> {
  const suite = await api.getSuite(id);
  if (!suite) throw new Error(`suite ${id} was not found; create it first with \`replays suite create --id ${id} --title "…"\``);
  return suite;
}

export interface RunUpdate {
  id: string;
  title?: string | undefined;
  status: ReviewRunStatus;
  summary?: string | undefined;
  /** Replaces the run's focus markers; an empty list clears them, absent keeps them. */
  focus?: FocusMarker[] | undefined;
  /** Replaces the run's Overview spec; one with no blocks clears it, absent keeps it. */
  overview?: OverviewSpec | undefined;
  group?: string | undefined;
  target?: string | undefined;
  measure?: string | undefined;
  measureMs?: number | undefined;
}

function registrationFor(suite: ReviewSuite, update: RunUpdate, now: () => Date): ReviewRunRegistration {
  const existing: ReviewSuiteRun | undefined = suite.runs.find((run) => run.id === update.id);
  assertTransition(update.id, existing?.status, update.status);
  const label = existing?.label ?? update.title;
  if (!label) throw new Error(`run ${update.id} is new; give it a --title`);
  return {
    id: update.id,
    sequence: existing?.sequence ?? nextSequence(suite.runs),
    label,
    status: update.status,
    startedAt: existing?.startedAt ?? now().toISOString(),
    ...(isTerminal(update.status) ? { finishedAt: existing?.finishedAt ?? now().toISOString() } : {}),
    ...(update.summary ? { summary: update.summary } : {}),
    ...(update.focus ? { focus: update.focus } : {}),
    ...(update.overview ? { overview: update.overview } : {}),
    ...groupingOf(update, existing),
  };
}

/** The grouping fields of an update, each falling back to what the run already has. */
function groupingOf(update: RunUpdate, existing: ReviewSuiteRun | undefined) {
  const group = update.group ?? existing?.group;
  const target = update.target ?? existing?.target;
  const measure = update.measure ?? existing?.measure;
  const measureMs = update.measureMs ?? existing?.measureMs;
  return {
    ...(group ? { group } : {}),
    ...(target ? { target } : {}),
    ...(measure ? { measure } : {}),
    ...(measureMs === undefined ? {} : { measureMs }),
  };
}

/** Registers a run or moves an existing one on, keeping the sequence, label and start the server pinned. */
export async function putRun(api: ReviewSuiteApi, suite: ReviewSuite, update: RunUpdate, now: () => Date = () => new Date()) {
  if (update.summary !== undefined) assertSummary(update.summary, 'summary');
  const registration = registrationFor(suite, update, now);
  const next = await api.registerRun(suite.id, registration);
  return { suite: next, run: next.runs.find((run) => run.id === update.id) ?? registration };
}

export async function addRun(api: ReviewSuiteApi, suiteId: string, update: RunUpdate) {
  return putRun(api, await loadSuite(api, suiteId), update);
}

/** `status` and `summary` are each optional but not both absent; the summary alone keeps the run's status. */
export async function updateRun(
  api: ReviewSuiteApi,
  suiteId: string,
  update: Omit<RunUpdate, 'status'> & { status?: ReviewRunStatus | undefined },
) {
  const suite = await loadSuite(api, suiteId);
  const run = suite.runs.find((item) => item.id === update.id);
  if (!run) throw new Error(`run ${update.id} is not in suite ${suiteId}; add it with \`replays suite run add\``);
  return putRun(api, suite, { ...update, status: update.status ?? run.status });
}

/** Re-registers the stored suite with a new summary; everything that is identity is repeated as stored. */
export async function setSuiteSummary(api: ReviewSuiteApi, suiteId: string, summary: string) {
  assertSummary(summary, 'summary');
  const { runs: _runs, people: _people, ...identity } = await loadSuite(api, suiteId);
  const registration: ReviewSuiteRegistration = { ...identity, summary };
  return api.registerSuite(registration);
}
