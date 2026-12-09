import { assertReplayContext, type ReplayContext, type SourceAttrs, sourceAttrs } from './context.ts';
import { assertCaptured } from './capture-profile.ts';
import { assertWhyTracks } from './interaction-timing.ts';
import { type ReplayPerfSummary, summarizePerformanceTrack } from './frame-timing.ts';
import type { ReplayCaptured, ReplayNetworkBody } from './network-bodies.ts';
import { type AliasedProfile, isProfileId, profileOf, readAliased } from './profiles.ts';
import { assertReplayPeople, minimalPeople, type ReplayPerson, type ReplayPersonSummary } from './people.ts';
import { assertOverview, type OverviewSpec } from './overview.ts';
import { assertReplayPanels, type ReplayPanels } from './panels.ts';
import type { KeepRecord } from './retention.ts';
import { assertVideoTracks, type ReplayVideoTrack } from './video-tracks.ts';

export type ConsoleLevel = 'debug' | 'info' | 'log' | 'warn' | 'error';

export interface ReplayConsoleEntry {
  at: number;
  level: ConsoleLevel;
  message: string;
  url?: string;
}

export interface ReplayNetworkEntry {
  id: string;
  at: number;
  duration: number;
  method: string;
  url: string;
  status: number;
  statusText: string;
  mimeType?: string;
  requestHeaders: Array<{ name: string; value: string }>;
  responseHeaders: Array<{ name: string; value: string }>;
  /** Backend trace ID (32 hex) from the trace headers the capture kept; src/shared/trace.ts. */
  traceId?: string;
  /** The request body, only when the capture asked for bodies (`network: 'bodies'`); src/shared/network-bodies.ts. */
  requestBody?: ReplayNetworkBody;
  /** The response body, under the same rules as `requestBody`. */
  responseBody?: ReplayNetworkBody;
}

export type { ReplayCaptured, ReplayNetworkBody } from './network-bodies.ts';

export interface ReplayStep {
  at: number;
  kind: string;
  label: string;
  /** Set by the recorder when the label was generated, not written by a person; src/shared/step-names.ts. */
  auto?: true;
  /** Derived on load, never stored: the step is part of the one before it (a click and the navigation it caused) and is not shown. */
  folded?: true;
  selector?: string;
  url?: string;
}

export type ReplayPerformanceKind = 'first-contentful-paint' | 'largest-contentful-paint' | 'long-task' | 'slow-interaction';

export interface ReplayPerformanceEntry {
  at: number;
  kind: ReplayPerformanceKind;
  /** Milliseconds from navigation start for paint metrics, or measured duration for tasks/interactions. */
  value: number;
  /** Event type only (for example `click`); never a selector or DOM text. */
  eventType?: string;
}

export interface ReplayPerformanceTrack {
  /** PerformanceObserver entry types this browser supported during capture. */
  supported: string[];
  entries: ReplayPerformanceEntry[];
  /** Numeric layout changes without DOM attribution. */
  layoutShifts?: { at: number; value: number; hadRecentInput: boolean }[];
  /** Foreground frame pacing estimates, not CPU or GPU profiling. */
  frames?: { at: number; elapsed: number; frames: number; dropped: number }[];
  /** Long Animation Frames over 50 ms with their heaviest scripts; Chromium only, absent elsewhere. */
  longFrames?: ReplayLongFrame[];
  /** Interactions with the INP-style breakdown; absent when Event Timing was unavailable. */
  interactions?: ReplayInteraction[];
}

/** One script that ran inside a long animation frame. invariant: `sourceURL` is origin and path only, never a query or hash. */
export interface ReplayLongFrameScript {
  sourceURL: string;
  sourceFunctionName: string;
  /** What started the script, for example `BUTTON#save.onclick` or `Window.requestAnimationFrame`. */
  invoker: string;
  invokerType: string;
  duration: number;
  forcedStyleAndLayoutDuration: number;
}

export interface ReplayLongFrame {
  /** Start of the frame, like every other `at` on the track. */
  at: number;
  duration: number;
  blockingDuration: number;
  /** Milliseconds after `at` that rendering started; 0 when the browser reported none. */
  renderStart: number;
  /** Milliseconds after `at` that style and layout started. */
  styleAndLayoutStart: number;
  /** At most three, longest first. */
  scripts: ReplayLongFrameScript[];
}

/** What an interaction target looked like, as safe as the privacy mode allows: masked modes keep only `tag` and `role`. */
export interface ReplayInteractionTarget {
  tag: string;
  role?: string;
  /** Accessible name or text, at most 40 characters; absent when the text is masked. */
  name?: string;
}

export interface ReplayInteraction {
  at: number;
  interactionId: number;
  /** The event that took longest in the group (`click`, `keydown`, `pointerdown`...). */
  eventType: string;
  /** Total duration from the browser, rounded to 8 ms. Equals inputDelay + processing + presentation. */
  duration: number;
  inputDelay: number;
  processing: number;
  presentation: number;
  target?: ReplayInteractionTarget;
  /** Index into `steps` of the step the interaction falls in. */
  step?: number;
  /** Index into `longFrames` of the overlapping long animation frame. */
  frame?: number;
}

export type { ReplayPanel, ReplayPanelEvent, ReplayPanels, ReplayPanelSnapshot } from './panels.ts';
export type { ReplayContext, ReplaySourceInput, ReplaySourceRef } from './context.ts';
export type { PersonIdentity, ReplayPerson, ReplayPersonSummary } from './people.ts';

/** Who made the recording: the capture CLI (an automated agent or script), or a person via an rrweb import. */
export type ReplaySource = 'agent' | 'human';

/** The bundle format this build writes and reads; the server names it in upload rejections so a CLI can say which side is behind. */
export const REPLAY_FORMAT_VERSION = 1;

export interface ReplayMeta {
  id: string;
  title: string;
  url: string;
  capturedAt: string;
  duration: number;
  viewport: { width: number; height: number };
  eventCount: number;
  version: 1;
  /** The bundle format the producer wrote (REPLAY_FORMAT_VERSION). Absent on bundles from before it existed. */
  formatVersion?: number;
  /** The capture's MP4, uploaded next to the bundle. With no rrweb events it is the picture the viewer plays (isVideoReplay). */
  videoFile?: string;
  /** Recordings that play in sync with the tab replay (src/shared/video-tracks.ts); with no events they are the whole replay. */
  videos?: ReplayVideoTrack[];
  /** Absent means 'agent'. */
  source?: ReplaySource;
  /** Free-form labels for filtering (`smoke`, `checkout`); lower-case, bounded. */
  tags?: string[];
  /** Why it was recorded: one of the deployment's profiles (src/shared/profiles.ts), checked on upload. Absent: inferred, or none. */
  profile?: string;
  /** @deprecated Use `profile`. Still read (old bundles, old producers); the server stores it as `profile`. */
  purpose?: string;
  /** People related to the recording (at most 10; src/shared/people.ts). */
  people?: ReplayPerson[];
  /** What this recording captured (written by the CLI and the recorder). */
  captured?: ReplayCaptured;
}

export const MAX_TAGS = 10;
const TAG = /^[a-z0-9][a-z0-9._:-]{0,39}$/;

export function isReplayTag(value: unknown): value is string {
  return typeof value === 'string' && TAG.test(value);
}

export function assertReplayTags(value: unknown, name = 'replay.meta.tags'): asserts value is string[] {
  if (!Array.isArray(value) || value.length > MAX_TAGS) throw new Error(`${name} must be an array of at most ${MAX_TAGS} entries`);
  if (!value.every(isReplayTag)) throw new Error(`${name} entries must be 1-40 characters of a-z, 0-9, ".", "_", ":" or "-"`);
}

export interface ReplayBundle {
  meta: ReplayMeta;
  events: Array<Record<string, unknown> & { timestamp: number }>;
  console: ReplayConsoleEntry[];
  network: ReplayNetworkEntry[];
  steps: ReplayStep[];
  /** Optional for backward compatibility and human rrweb imports. */
  performance?: ReplayPerformanceTrack;
  /** Optional, opt-in test-run metadata. */
  context?: ReplayContext;
  /** Optional app panels: state the app chose to expose (see src/shared/panels.ts). */
  panels?: ReplayPanels;
  /** Optional Overview tab story the author attached (see src/shared/overview.ts); absent, the replay has no Overview tab. */
  overview?: OverviewSpec;
  /** Optional runner correlation for an explicitly registered review suite run. */
  suiteRun?: { suiteId: string; runId: string };
}

export const MAX_PERFORMANCE_ENTRIES = 500;
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const PERFORMANCE_TYPES = new Set([
  'paint',
  'largest-contentful-paint',
  'longtask',
  'event',
  'layout-shift',
  'animation-frame',
  'long-animation-frame',
]);
const PERFORMANCE_KINDS = new Set<ReplayPerformanceKind>([
  'first-contentful-paint',
  'largest-contentful-paint',
  'long-task',
  'slow-interaction',
]);

export function assertReplayId(id: string) {
  if (!ID.test(id)) throw new Error('replay id must contain lowercase letters, digits, and dashes');
  return id;
}

/**
 * A recording whose picture is its video (`meta.videoFile`) because there is no page to record: a native app, a
 * simulator, a desktop. Its `events` are empty and every track's `at` counts from the video's first frame. A bundle
 * that lists `meta.videos` is a video-only replay of tracks instead (src/shared/video-tracks.ts), which has its own clock.
 */
export function isVideoReplay(bundle: Pick<ReplayBundle, 'events' | 'meta'>) {
  return (
    bundle.events.length === 0 &&
    !bundle.meta.videos?.length &&
    typeof bundle.meta.videoFile === 'string' &&
    bundle.meta.videoFile.length > 0
  );
}

/**
 * invariant: a bundle has a picture to play, an rrweb recording, video tracks (their clock stands in for the events) or
 * a video with a length. An rrweb bundle's `videoFile` stays unchecked, as it always was: there it only names a download.
 */
function assertPicture(replay: Partial<ReplayBundle> & Pick<ReplayBundle, 'meta'>) {
  if (!Array.isArray(replay.events)) throw new Error('replay.events must contain an rrweb recording');
  if (replay.events.length >= 2) return;
  if (replay.events.length === 0 && replay.meta.videos?.length) return;
  if (!isVideoReplay({ events: replay.events, meta: replay.meta })) throw new Error('replay.events must contain an rrweb recording');
  if (!(Number(replay.meta.duration) > 0)) throw new Error('a video replay needs a positive meta.duration');
}

export function assertReplayBundle(value: unknown): asserts value is ReplayBundle {
  if (!value || typeof value !== 'object') throw new Error('replay must be an object');
  const replay = value as Partial<ReplayBundle>;
  if (!replay.meta || typeof replay.meta !== 'object') throw new Error('replay.meta is required');
  assertReplayId(String(replay.meta.id ?? ''));
  if (typeof replay.meta.title !== 'string') throw new Error('replay.meta.title must be a string');
  if (replay.meta.videos !== undefined) assertVideoTracks(replay.meta.videos);
  assertPicture({ ...replay, meta: replay.meta });
  if (!Array.isArray(replay.steps) || !Array.isArray(replay.console) || !Array.isArray(replay.network)) {
    throw new Error('replay tracks must be arrays');
  }
  if (replay.meta.version !== 1) throw new Error('unsupported replay version');
  if (replay.meta.formatVersion !== undefined) {
    if (!Number.isInteger(replay.meta.formatVersion) || replay.meta.formatVersion < 1)
      throw new Error('replay.meta.formatVersion must be a positive integer');
    if (replay.meta.formatVersion > REPLAY_FORMAT_VERSION)
      throw new Error(`replay.meta.formatVersion ${replay.meta.formatVersion} is newer than the supported format ${REPLAY_FORMAT_VERSION}`);
  }
  if (!Number.isFinite(replay.meta.duration) || Number(replay.meta.duration) < 0) {
    throw new Error('replay duration is invalid');
  }
  if (replay.meta.source !== undefined && replay.meta.source !== 'agent' && replay.meta.source !== 'human') {
    throw new Error("replay.meta.source must be 'agent' or 'human'");
  }
  if (replay.meta.tags !== undefined) assertReplayTags(replay.meta.tags);
  // why: only the shape here; the server checks the id against the profiles it defines.
  const aliased: AliasedProfile = replay.meta;
  for (const key of ['profile', 'purpose'] as const)
    if (aliased[key] !== undefined && !isProfileId(aliased[key]))
      throw new Error(`replay.meta.${key} must be a profile id (lower-case letters, digits and "-")`);
  replayProfileId(aliased);
  if (replay.meta.people !== undefined) assertReplayPeople(replay.meta.people);
  if (replay.meta.captured !== undefined) assertCaptured(replay.meta.captured, 'replay.meta.captured');
  if (replay.context !== undefined) assertReplayContext(replay.context);
  if (replay.panels !== undefined) assertReplayPanels(replay.panels);
  if (replay.overview !== undefined) assertOverview(replay.overview, 'replay.overview');
  if (replay.suiteRun !== undefined) {
    const suiteRun = replay.suiteRun;
    if (!suiteRun || typeof suiteRun !== 'object') throw new Error('replay.suiteRun is invalid');
    if (Object.keys(suiteRun).some((key) => !['suiteId', 'runId'].includes(key)))
      throw new Error('replay.suiteRun contains unsupported fields');
    assertReplayId(String(suiteRun.suiteId ?? ''));
    if (typeof suiteRun.runId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9-]{0,79}$/.test(suiteRun.runId)) {
      throw new Error('replay.suiteRun.runId is invalid');
    }
  }
  if (replay.performance !== undefined) {
    const track = replay.performance;
    if (
      !track ||
      !Array.isArray(track.supported) ||
      !track.supported.every((type) => typeof type === 'string' && PERFORMANCE_TYPES.has(type))
    ) {
      throw new Error('replay.performance.supported is invalid');
    }
    if (!Array.isArray(track.entries) || track.entries.length > MAX_PERFORMANCE_ENTRIES) {
      throw new Error(`replay.performance.entries must contain at most ${MAX_PERFORMANCE_ENTRIES} entries`);
    }
    if (
      track.layoutShifts !== undefined &&
      (!Array.isArray(track.layoutShifts) ||
        track.layoutShifts.length > 500 ||
        track.layoutShifts.some(
          (entry) =>
            !entry ||
            !Number.isFinite(entry.at) ||
            entry.at < 0 ||
            !Number.isFinite(entry.value) ||
            entry.value < 0 ||
            typeof entry.hadRecentInput !== 'boolean',
        ))
    )
      throw new Error('Invalid layout shift track');
    if (
      track.frames !== undefined &&
      (!Array.isArray(track.frames) ||
        track.frames.length > 600 ||
        track.frames.some(
          (entry) =>
            !entry ||
            !Number.isFinite(entry.at) ||
            entry.at < 0 ||
            !Number.isFinite(entry.elapsed) ||
            entry.elapsed <= 0 ||
            !Number.isInteger(entry.frames) ||
            entry.frames < 0 ||
            !Number.isInteger(entry.dropped) ||
            entry.dropped < 0,
        ))
    )
      throw new Error('Invalid frame pacing track');
    assertWhyTracks(track);
    for (const entry of track.entries) {
      if (
        !entry ||
        !Number.isFinite(entry.at) ||
        entry.at < 0 ||
        !PERFORMANCE_KINDS.has(entry.kind) ||
        !Number.isFinite(entry.value) ||
        entry.value < 0 ||
        (entry.eventType !== undefined &&
          !/^(click|keydown|keyup|input|beforeinput|pointerdown|pointerup|compositionend)$/.test(entry.eventType))
      ) {
        throw new Error('replay.performance.entries contains an invalid entry');
      }
    }
  }
}

/**
 * agent-browser's HAR keeps a redirect hop as its own entry with status 0, no
 * response headers and an empty statusText, and drops the 3xx response itself.
 * A request still in flight when capture stops looks the same. Neither failed.
 */
export function hasNoResponse(entry: Pick<ReplayNetworkEntry, 'status' | 'statusText'>) {
  return entry.status === 0 && !entry.statusText;
}

/** HTTP errors, and network failures, which carry Chrome's `net::ERR_*` text. */
export function isFailedRequest(entry: Pick<ReplayNetworkEntry, 'status' | 'statusText'>) {
  return entry.status >= 400 || (entry.status === 0 && Boolean(entry.statusText));
}

/**
 * The list's compact timeline: enough to draw a mini scrubber without loading the bundle.
 * Times are ms on the replay timeline (0 … duration).
 */
export interface ReplayTimelineSummary {
  /** Step start times, ascending; at most TIMELINE_CAP (evenly thinned beyond that). */
  steps: number[];
  /** Console errors and failed requests, merged when within 0.5 % of the duration; `at` is the earliest member. */
  errors: Array<{ at: number; count: number }>;
}

/** A context source as the list shows it: a link out (pull request, issue, ticket). */
export interface ReplaySourceLink {
  provider: string;
  /** The producer's own label, else the provider's default (`acme/api#12`); empty when there is none. */
  label: string;
  url: string;
  /** The source's attributes from its provider, capped for the list (SUMMARY_SOURCE_ATTRS short values). */
  attrs?: SourceAttrs;
}

// why: bump when ReplaySummary gains derived fields: stored sidecars of an older version are rebuilt lazily.
// why: version 11 adds `firstError`, so a suite's error count can name the first error.
// why: version 10 adds `perf`, the performance numbers a suite compares runs by.
// why: version 9 renames purpose to profile (8 combined purposes, people, source attributes and plugin summary fields).
export const SUMMARY_VERSION = 11;
const FIRST_ERROR_TEXT = 120;
export const TIMELINE_CAP = 200;
const MAX_SOURCE_LINKS = 3;
const SUMMARY_SOURCE_ATTRS = 4;
const SUMMARY_ATTR_TEXT = 80;

/** One value a plugin's `summaryFields` derives into the summary (src/server/summary-fields.ts). */
export type SummaryFieldValue = string | number | boolean | null;

/** The earliest console error or failed request, for a row that says what its error count is made of. */
export interface ReplayFirstError {
  kind: 'console' | 'request';
  message: string;
}

/** The small sidecar (`meta.json`) the index lists and filters without loading bundles. */
export interface ReplaySummary {
  id: string;
  title: string;
  url: string;
  host: string;
  capturedAt: string;
  duration: number;
  steps: number;
  consoleErrors: number;
  failedRequests: number;
  /** The earliest error of either kind, its message cut to 120 characters; absent when there is none. */
  firstError?: ReplayFirstError;
  source: ReplaySource;
  /** SUMMARY_VERSION the sidecar was built with; absent on version 1 sidecars. */
  summaryVersion?: number;
  /** Recorded viewport, for poster aspect ratios. */
  viewport?: { width: number; height: number };
  timeline?: ReplayTimelineSummary;
  /** Frame rate, longest task and blocking time, when the recording captured them. */
  perf?: ReplayPerfSummary;
  /** `meta.tags`, as given. */
  tags?: string[];
  /** Up to three context sources, in bundle order. */
  sources?: ReplaySourceLink[];
  /** The review suite run the replay was recorded for. */
  suiteRun?: { suiteId: string; runId: string };
  /**
   * Why it was recorded: `meta.profile`, else what a plugin's `infer` says (the server applies that when it lists,
   * so stored sidecars only ever hold the explicit one). Absent when neither applies.
   */
  profile?: string;
  /** True when `profile` was inferred rather than set by the producer. Inferred profiles never make a replay permanent. */
  profileInferred?: boolean;
  /** @deprecated Use `profile`; always equal to it. */
  purpose?: string;
  /** @deprecated Use `profileInferred`; always equal to it. */
  purposeInferred?: boolean;
  /** Small values derived by plugins at upload (`api.summaryFields`), keyed by plugin name; capped per plugin. */
  ext?: Record<string, Record<string, SummaryFieldValue>>;
  /** Which summary-field sets built `ext` (`plugin/name@version,…`); a sidecar built by another set is rebuilt. */
  extVersion?: string;
  /** `meta.people`; in API responses with the deployment's avatar and profile links. */
  people?: ReplayPersonSummary[];
  /** Pinned by someone with access (never expires); added by the server, never stored in meta.json. */
  kept?: KeepRecord;
  /** When retention removes it; null when it never expires. Added by the server per request. */
  expiresAt?: string | null;
  /**
   * The poster's ThumbHash (src/shared/thumbhash.ts, base64): its colours and shape in ~25 bytes, painted while the
   * poster loads. Set once the server has rendered a poster; absent before that, without posters, and on older replays.
   */
  thumbhash?: string;
}

export interface ReplayFilters {
  q?: string;
  host?: string;
  errors?: boolean;
  source?: ReplaySource;
  tag?: string;
  profile?: string;
  /** @deprecated Use `profile`. */
  purpose?: string;
  /**
   * Plugin index filters, `x-<name>` query parameter → value (`api.indexFilter`). The server's plugin filters match these;
   * `matchesFilters` ignores them.
   */
  params?: Record<string, string>;
}

export function hostOf(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function thin(values: number[], cap: number) {
  if (values.length <= cap) return values;
  return Array.from({ length: cap }, (_, index) => values[Math.round((index * (values.length - 1)) / (cap - 1))]!);
}

/** Errors at `times` (ascending) merged into groups no wider than `window` ms, at most `cap` groups. */
export function mergeErrorTimes(times: number[], window: number, cap = TIMELINE_CAP) {
  const groups: Array<{ at: number; count: number }> = [];
  for (const at of times) {
    const last = groups.at(-1);
    if (last && at - last.at <= window) last.count++;
    else groups.push({ at, count: 1 });
  }
  if (groups.length > cap) {
    const rest = groups.splice(cap - 1);
    groups.push({ at: rest[0]!.at, count: rest.reduce((total, group) => total + group.count, 0) });
  }
  return groups;
}

export function summarizeTimeline(bundle: Pick<ReplayBundle, 'meta' | 'steps' | 'console' | 'network'>): ReplayTimelineSummary {
  const duration = Math.max(0, bundle.meta.duration);
  const clamp = (at: number) => Math.round(Math.min(duration, Math.max(0, Number.isFinite(at) ? at : 0)));
  const steps = thin(
    bundle.steps.map((step) => clamp(step.at)).sort((a, b) => a - b),
    TIMELINE_CAP,
  );
  const errorTimes = [
    ...bundle.console.filter((entry) => entry.level === 'error').map((entry) => clamp(entry.at)),
    ...bundle.network.filter(isFailedRequest).map((entry) => clamp(entry.at)),
  ].sort((a, b) => a - b);
  // why: 0.5 % of the duration: about one dot per pixel at the widest list row, and at most ~200 groups.
  return { steps, errors: mergeErrorTimes(errorTimes, Math.max(1, duration * 0.005)) };
}

function cut(text: string) {
  const line = text.trim().replace(/\s+/g, ' ');
  return line.length > FIRST_ERROR_TEXT ? `${line.slice(0, FIRST_ERROR_TEXT - 1)}…` : line;
}

function firstErrorOf(bundle: ReplayBundle): ReplayFirstError | undefined {
  const logged = bundle.console.filter((entry) => entry.level === 'error').toSorted((a, b) => a.at - b.at)[0];
  const failed = bundle.network.filter(isFailedRequest).toSorted((a, b) => a.at - b.at)[0];
  if (logged && (!failed || logged.at <= failed.at)) return { kind: 'console', message: cut(logged.message) };
  if (!failed) return undefined;
  return { kind: 'request', message: cut(`${failed.method} ${failed.url} ${failed.status || failed.statusText}`) };
}

export function summarizeReplay(bundle: ReplayBundle): ReplaySummary {
  const { meta } = bundle;
  const consoleErrors = bundle.console.filter((entry) => entry.level === 'error').length;
  const failedRequests = bundle.network.filter(isFailedRequest).length;
  const perf = summarizePerformanceTrack(bundle.performance);
  const firstError = firstErrorOf(bundle);
  const sources = (bundle.context?.sources ?? []).slice(0, MAX_SOURCE_LINKS).map((source) => {
    const attrs = sourceAttrs(source.attrs, SUMMARY_SOURCE_ATTRS, SUMMARY_ATTR_TEXT);
    return { provider: source.provider, label: source.label ?? source.ref ?? '', url: source.url, ...(attrs ? { attrs } : {}) };
  });
  return {
    id: meta.id,
    title: meta.title,
    url: meta.url,
    host: hostOf(meta.url),
    capturedAt: meta.capturedAt,
    duration: meta.duration,
    steps: bundle.steps.length,
    consoleErrors,
    failedRequests,
    ...(firstError ? { firstError } : {}),
    source: meta.source ?? 'agent',
    summaryVersion: SUMMARY_VERSION,
    ...(meta.viewport?.width > 0 && meta.viewport.height > 0
      ? { viewport: { width: meta.viewport.width, height: meta.viewport.height } }
      : {}),
    timeline: summarizeTimeline(bundle),
    ...(perf ? { perf } : {}),
    ...(meta.tags?.length ? { tags: meta.tags } : {}),
    ...(sources.length ? { sources } : {}),
    ...(bundle.suiteRun ? { suiteRun: { suiteId: bundle.suiteRun.suiteId, runId: bundle.suiteRun.runId } } : {}),
    ...summaryProfile(replayProfileId(meta), false),
    ...(meta.people?.length ? { people: minimalPeople(meta.people) } : {}),
  };
}

/** The replay's profile id: `meta.profile`, else the deprecated `meta.purpose`. Throws when they disagree. */
export function replayProfileId(meta: AliasedProfile) {
  return readAliased(meta.profile, meta.purpose, 'replay.meta.profile and replay.meta.purpose');
}

/** The meta with its profile under the current name only. */
export function withMetaProfile<T extends AliasedProfile>(
  meta: T,
  profile: string | undefined,
): Omit<T, 'profile' | 'purpose'> & { profile?: string } {
  const { profile: _profile, purpose: _purpose, ...rest } = meta;
  return { ...rest, ...(profile ? { profile } : {}) };
}

/** The profile fields of a summary; `purpose` and `purposeInferred` mirror the others for older API clients. */
interface SummaryProfile {
  profile?: string;
  profileInferred?: boolean;
  purpose?: string;
  purposeInferred?: boolean;
}

/** A summary's profile fields, with the deprecated `purpose` mirror the HTTP API keeps serving. */
export function summaryProfile(id: string | undefined, inferred: boolean): SummaryProfile {
  return id ? { profile: id, profileInferred: inferred, purpose: id, purposeInferred: inferred } : {};
}

/** A summary's own profile, read from a sidecar of any version (those from before the rename only say `purpose`). */
export function profileOfSummary(summary: SummaryProfile): { id: string | undefined; inferred: boolean } {
  return { id: summary.profile ?? summary.purpose, inferred: (summary.profileInferred ?? summary.purposeInferred) === true };
}

/** The summary without any profile, so the catalog can infer one again. */
export function withoutProfile<T extends SummaryProfile>(summary: T): Omit<T, keyof SummaryProfile> {
  const { profile: _profile, profileInferred: _inferred, purpose: _purpose, purposeInferred: _purposeInferred, ...rest } = summary;
  return rest;
}

/** The summary without the deprecated mirror fields, for comparisons that would otherwise count every change twice. */
export function withoutPurposeMirror<T extends SummaryProfile>(summary: T): Omit<T, 'purpose' | 'purposeInferred'> {
  const { purpose: _purpose, purposeInferred: _inferred, ...rest } = summary;
  return rest;
}

export function isReplaySummary(value: unknown): value is ReplaySummary {
  if (!value || typeof value !== 'object') return false;
  const summary = value as Record<string, unknown>;
  return (
    ['id', 'title', 'url', 'host', 'capturedAt'].every((key) => typeof summary[key] === 'string') &&
    ['duration', 'steps', 'consoleErrors', 'failedRequests'].every((key) => Number.isFinite(summary[key])) &&
    (summary.source === 'agent' || summary.source === 'human')
  );
}

export function matchesFilters(summary: ReplaySummary, filters: ReplayFilters) {
  const query = filters.q?.trim().toLowerCase();
  if (query && ![summary.title, summary.url, summary.id].some((value) => value.toLowerCase().includes(query))) return false;
  if (filters.host && summary.host !== filters.host) return false;
  if (filters.errors && summary.consoleErrors + summary.failedRequests === 0) return false;
  if (filters.source && summary.source !== filters.source) return false;
  if (filters.tag && !summary.tags?.includes(filters.tag)) return false;
  const profile = profileOf(filters);
  if (profile && summary.profile !== profile) return false;
  return true;
}

export function formatClock(milliseconds: number) {
  // why: integer tenths avoid float drift and "0:60.0" when 59.96 s rounds up.
  const tenths = Math.round(Math.max(0, milliseconds) / 100);
  const minutes = Math.floor(tenths / 600);
  const rest = tenths % 600;
  return `${minutes}:${String(Math.floor(rest / 10)).padStart(2, '0')}.${rest % 10}`;
}

/** "0:00.012": the clock to the millisecond, for list rows where many events land within the same tenth. */
export function formatClockPrecise(milliseconds: number) {
  const whole = Math.round(Math.max(0, milliseconds));
  const minutes = Math.floor(whole / 60_000);
  const rest = whole % 60_000;
  return `${minutes}:${String(Math.floor(rest / 1000)).padStart(2, '0')}.${String(rest % 1000).padStart(3, '0')}`;
}
