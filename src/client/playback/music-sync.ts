import { musicGain, musicOffset } from '../../shared/music.ts';

/** Replay time to output time for the version on screen: the export's own map in the viewer, the edit timeline in the editor. */
export interface MusicClock {
  /** Output length, ms. */
  outputMs: number;
  /** Output time (ms) at which replay time `time` is shown. */
  outputAt(time: number): number;
}

export interface MusicTarget {
  /** Whether the track should be sounding now. */
  playing: boolean;
  /** Output time the playhead is at, ms. */
  output: number;
  /** Linear gain for this moment: the chosen volume, the closing fade, 0 when muted. */
  gain: number;
}

/** What the track should be doing for a playhead at `time`. */
export function musicTarget(input: {
  status: 'paused' | 'playing' | 'ended';
  time: number;
  clock: MusicClock;
  volume: number;
  muted: boolean;
  allowed: boolean;
}): MusicTarget {
  const output = Math.max(0, Math.min(input.clock.outputMs, input.clock.outputAt(input.time)));
  const playing = input.status === 'playing' && input.allowed && output < input.clock.outputMs;
  return { playing, output, gain: input.muted ? 0 : musicGain(output, input.clock.outputMs, input.volume) };
}

/**
 * True when `next` shows the playhead at `time` somewhere else in the finished video than `previous` did, or the video
 * ends elsewhere: an edit made while it plays (a cut, a trim, a speed range, an undo). A new volume or mute is not one.
 */
export function clockMoved(previous: MusicClock, next: MusicClock, time: number): boolean {
  return previous.outputMs !== next.outputMs || previous.outputAt(time) !== next.outputAt(time);
}

/** Where the music was last lined up with the video: wall-clock ms and the output time it had then. */
export interface MusicAnchor {
  wall: number;
  output: number;
}

/** A jump smaller than this is the same stretch of music: a cut skipped, a speed-up ending. */
export const MUSIC_JUMP_MS = 400;

/**
 * True when the playhead has moved somewhere the music is not: the track plays in real time from its anchor, so a seek
 * that keeps output time continuous (the editor skipping a cut) leaves it alone and only a real jump moves it.
 */
export function musicJumped(anchor: MusicAnchor | undefined, output: number, now: number): boolean {
  if (!anchor) return true;
  return Math.abs(anchor.output + (now - anchor.wall) - output) > MUSIC_JUMP_MS;
}

/** Seconds into a track `length` seconds long for output time `output` (ms); 0 while the length is unknown. */
export function trackSeconds(output: number, length: number): number {
  if (!Number.isFinite(length) || length <= 0) return 0;
  return musicOffset(output, length * 1000) / 1000;
}
