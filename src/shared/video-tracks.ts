/**
 * Video tracks: recordings that play beside (or instead of) the rrweb tab replay, such as the whole desktop or a phone
 * screen. Each track is an MP4 stored next to the bundle and placed on the replay clock by its `offset`.
 */

export type ReplayVideoTrackKind = 'desktop' | 'mobile' | 'tab' | 'other';

export interface ReplayVideoTrack {
  /** Names the stored file (`video-<id>.mp4`): 1 to 40 characters of a-z, 0-9 and "-". */
  id: string;
  /** What the viewer shows above the video ("Desktop", "Phone"). */
  label: string;
  kind: ReplayVideoTrackKind;
  /** Milliseconds on the replay clock (0 is the first rrweb event) at which the video's first frame was recorded; negative when it started earlier. */
  offset: number;
  /** Length of the video in milliseconds, when the producer knows it. */
  duration?: number;
  width?: number;
  height?: number;
}

export const MAX_VIDEO_TRACKS = 8;
const TRACK_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const KINDS = new Set<string>(['desktop', 'mobile', 'tab', 'other']);
const FIELDS = new Set(['id', 'label', 'kind', 'offset', 'duration', 'width', 'height']);
/** A day either side of the replay: far beyond any real recording, small enough to stay an exact integer. */
const MAX_OFFSET = 24 * 60 * 60 * 1000;

export function isVideoTrackId(value: unknown): value is string {
  return typeof value === 'string' && TRACK_ID.test(value);
}

/** The track's file next to `replay.json` and its storage key suffix. */
export function videoTrackFile(id: string) {
  if (!isVideoTrackId(id)) throw new Error('video track id must be 1-40 characters of a-z, 0-9 and "-"');
  return `video-${id}.mp4`;
}

const isPositive = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0;
const isSize = (value: unknown) => Number.isInteger(value) && Number(value) > 0 && Number(value) <= 16_384;

function assertTrackShape(track: unknown, at: string): asserts track is Record<string, unknown> {
  if (!track || typeof track !== 'object' || Array.isArray(track)) throw new Error(`${at} must be an object`);
  if (Object.keys(track).some((key) => !FIELDS.has(key))) throw new Error(`${at} contains unsupported fields`);
}

function assertTrackTiming(entry: Record<string, unknown>, at: string) {
  const { offset, duration } = entry;
  if (typeof offset !== 'number' || !Number.isFinite(offset) || Math.abs(offset) > MAX_OFFSET)
    throw new Error(`${at}.offset must be a number of milliseconds within a day of the replay`);
  if (duration !== undefined && !isPositive(duration)) throw new Error(`${at}.duration must be a positive number of milliseconds`);
  for (const key of ['width', 'height']) {
    if (entry[key] !== undefined && !isSize(entry[key])) throw new Error(`${at}.${key} must be a positive integer`);
  }
}

function assertTrack(track: unknown, at: string, ids: Set<string>) {
  assertTrackShape(track, at);
  const { id, label, kind } = track;
  if (!isVideoTrackId(id)) throw new Error(`${at}.id must be 1-40 characters of a-z, 0-9 and "-"`);
  if (ids.has(id)) throw new Error(`${at}.id repeats "${id}"`);
  ids.add(id);
  if (typeof label !== 'string' || !label.trim() || label.length > 80) throw new Error(`${at}.label must be 1-80 characters`);
  if (typeof kind !== 'string' || !KINDS.has(kind)) throw new Error(`${at}.kind must be desktop, mobile, tab or other`);
  assertTrackTiming(track, at);
}

export function assertVideoTracks(value: unknown, name = 'replay.meta.videos'): asserts value is ReplayVideoTrack[] {
  if (!Array.isArray(value) || value.length > MAX_VIDEO_TRACKS)
    throw new Error(`${name} must be an array of at most ${MAX_VIDEO_TRACKS} tracks`);
  const ids = new Set<string>();
  for (const [index, track] of value.entries()) assertTrack(track, `${name}[${index}]`, ids);
}

/** The custom event that ends a video-only replay's synthetic clock; the viewer reads it to give the videos the stage. */
export const VIDEO_CLOCK_TAG = 'replays-video-clock';

interface ClockMeta {
  url: string;
  capturedAt: string;
  duration: number;
  viewport: { width: number; height: number };
  videos?: ReplayVideoTrack[];
}

/** The span the video tracks cover on the replay clock, from 0 (the replay's start) to the last track's end. */
export function videoTracksSpan(tracks: readonly ReplayVideoTrack[]) {
  return Math.max(0, ...tracks.map((track) => track.offset + (track.duration ?? 0)));
}

const element = (id: number, tagName: string, childNodes: unknown[] = []) => ({ type: 2, id, tagName, attributes: {}, childNodes });

/**
 * The clock for a video-only replay: a blank page that lasts as long as the replay (or its longest track). The
 * player, timeline and steps all run on rrweb events, so a replay without a tab recording gets these instead.
 */
export function videoClockEvents(meta: ClockMeta): Array<Record<string, unknown> & { timestamp: number }> {
  const parsed = Date.parse(meta.capturedAt);
  const start = Number.isFinite(parsed) ? parsed : 0;
  const duration = Math.max(1, meta.duration, videoTracksSpan(meta.videos ?? []));
  const { width, height } = meta.viewport;
  const snapshot = { type: 0, id: 1, childNodes: [element(2, 'html', [element(3, 'head'), element(4, 'body')])] };
  return [
    { type: 4, timestamp: start, data: { href: meta.url, width, height } },
    { type: 2, timestamp: start, data: { node: snapshot, initialOffset: { left: 0, top: 0 } } },
    { type: 5, timestamp: start + duration, data: { tag: VIDEO_CLOCK_TAG, payload: {} } },
  ];
}
