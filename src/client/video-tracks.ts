import type { ReplayBundle } from '../shared/replay.ts';
import { INACTIVE_SKIP_SPEED } from '../shared/skip.ts';
import { VIDEO_CLOCK_TAG, type ReplayVideoTrack, videoClockEvents } from '../shared/video-tracks.ts';
import type { PlayerState } from './playback/types.ts';
import { apiUrl } from './api/fetch.ts';

export type TrackPhase = 'before' | 'during' | 'after';

/** Browsers refuse playback rates outside roughly 1/16 to 16; a skip's fast-forward is held at the top. */
const MIN_RATE = 1 / 16;
const MAX_RATE = 16;
/** How far (s) a playing video may wander from the replay clock before it is moved back; seeking a video costs a decode. */
const DRIFT_TOLERANCE = 0.25;

/** Where `track` is at replay time `ms`: before its first frame, inside it (at `seconds` into the video), or past its end. */
export function trackPosition(track: ReplayVideoTrack, ms: number): { phase: TrackPhase; seconds: number } {
  const into = ms - track.offset;
  if (into < 0) return { phase: 'before', seconds: 0 };
  if (track.duration !== undefined && into >= track.duration) return { phase: 'after', seconds: track.duration / 1000 };
  return { phase: 'during', seconds: into / 1000 };
}

/** The rate a track plays at: the chosen speed, or the skip's fast-forward while an idle stretch is skipped. */
export function trackRate(state: Pick<PlayerState, 'speed' | 'skipping'>) {
  const rate = state.skipping ? Math.max(state.speed, INACTIVE_SKIP_SPEED) : state.speed;
  return Math.min(MAX_RATE, Math.max(MIN_RATE, rate));
}

/** Whether a video at `current` seconds is far enough from `target` to seek it; the tolerance grows with the rate. */
export function drifted(current: number, target: number, rate: number) {
  return Math.abs(current - target) > DRIFT_TOLERANCE * Math.max(1, rate / 4);
}

export interface VideoTracksLayout {
  /** `side`: the tab replay with the videos beside it; `only`: a video-only replay, the videos take the stage. */
  layout: 'side' | 'only';
  tracks: ReplayVideoTrack[];
}

export function videoTracksLayout(bundle: ReplayBundle): VideoTracksLayout | undefined {
  const tracks = bundle.meta.videos;
  if (!tracks?.length) return undefined;
  const clock: unknown = bundle.events.at(-1)?.data;
  const tag = clock && typeof clock === 'object' && 'tag' in clock ? clock.tag : undefined;
  return { layout: tag === VIDEO_CLOCK_TAG ? 'only' : 'side', tracks };
}

/** A video-only replay has no tab recording, so the player, timeline and steps run on a blank page's clock instead. */
export function eventsWithVideoClock(bundle: ReplayBundle): ReplayBundle['events'] {
  const { events, meta } = bundle;
  return Array.isArray(events) && events.length === 0 && meta?.videos?.length ? videoClockEvents(meta) : events;
}

export function videoTrackUrl(replayId: string, trackId: string) {
  return apiUrl(`replays/${encodeURIComponent(replayId)}/videos/${encodeURIComponent(trackId)}`);
}
