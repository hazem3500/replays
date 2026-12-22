/**
 * Background music for an edited replay: one track from the host's library (`music.tracks` in the config), laid under the
 * FINISHED video. Its clock is output time (what a viewer of the export sits through), never replay time, so cuts and
 * speed-ups neither chop nor speed it: it starts with the video, loops while the video is longer, and fades out at the end.
 * The viewer, the editor preview and the MP4 export all take their timing from here.
 */

/** The replay's music in the edit list (`edits.music`). */
export interface ReplayMusic {
  /** A track id from the host's library (`GET /api/music`). A track the host has since removed plays as silence. */
  track: string;
  /** Linear gain, 0 to 1; absent means DEFAULT_MUSIC_VOLUME. */
  volume?: number;
}

/** A track as the server lists it (`GET /api/music`): what a picker shows, and the licence the host recorded for it. */
export interface MusicTrack {
  id: string;
  title: string;
  artist?: string;
  /** Length in ms, when the host recorded it. */
  durationMs?: number;
  /** The licence the host holds the recording under, e.g. "CC0 1.0". */
  license: string;
  licenseUrl?: string;
}

export const MUSIC_TRACK_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Most tracks one library lists: a picker, not a catalogue. */
export const MAX_MUSIC_TRACKS = 100;
/** Quiet enough to sit under a narrated or captioned walkthrough. */
export const DEFAULT_MUSIC_VOLUME = 0.4;
/** How long the music takes to fade out at the end of the video. */
export const MUSIC_FADE_OUT_MS = 2000;

/** The gain a music entry asks for, 0 to 1. */
export function musicVolume(music: Pick<ReplayMusic, 'volume'> | undefined): number {
  const volume = music?.volume;
  return typeof volume === 'number' && Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : DEFAULT_MUSIC_VOLUME;
}

/** The entry as stored: volume to two places, left out at the default; undefined without a track. */
export function normalizeMusic(music: ReplayMusic | undefined): ReplayMusic | undefined {
  if (!music?.track) return undefined;
  const volume = Math.round(musicVolume(music) * 100) / 100;
  return { track: music.track, ...(volume === DEFAULT_MUSIC_VOLUME ? {} : { volume }) };
}

/** When the closing fade starts and how long it lasts for a video of `outputMs`: a short video fades over its last third. */
export function musicFade(outputMs: number): { start: number; duration: number } {
  const total = Math.max(0, outputMs);
  const duration = Math.min(MUSIC_FADE_OUT_MS, total / 3);
  return { start: total - duration, duration };
}

/** The gain at output time `at` (ms): `volume` until the closing fade, then a straight line down to silence at the end. */
export function musicGain(at: number, outputMs: number, volume: number): number {
  const { start, duration } = musicFade(outputMs);
  if (at <= start || duration <= 0) return at > outputMs ? 0 : volume;
  return volume * Math.max(0, Math.min(1, (outputMs - at) / duration));
}

/** Where in a track of `trackMs` the music is at output time `at`: the track repeats for as long as the video runs. */
export function musicOffset(at: number, trackMs: number): number {
  if (!(trackMs > 0)) return 0;
  return ((Math.max(0, at) % trackMs) + trackMs) % trackMs;
}
