import { musicFade } from '../../shared/music.ts';

/** The background track an export lays under its video. */
export interface RenderMusic {
  /** Absolute path of the audio file. */
  file: string;
  /** Linear gain, 0 to 1. */
  volume: number;
}

/** Seconds as ffmpeg takes them: millisecond precision, no trailing zeros. */
const secs = (ms: number) => String(Number((ms / 1000).toFixed(3)));

/**
 * The ffmpeg arguments that add the track: the audio as a second input that repeats (`-stream_loop -1`), only its audio
 * stream mapped (an mp3's cover art is a video stream and stays out), gain then the closing fade
 * (src/shared/music.ts `musicFade`), AAC, and the video's exact length so the endless input stops with the video.
 * `inputs` go before the output options, `output` among them.
 */
export function musicArgs(music: RenderMusic, outputMs: number): { inputs: string[]; output: string[] } {
  const fade = musicFade(outputMs);
  const filters = [`volume=${music.volume}`];
  if (fade.duration > 0) filters.push(`afade=t=out:st=${secs(fade.start)}:d=${secs(fade.duration)}`);
  return {
    inputs: ['-stream_loop', '-1', '-i', music.file],
    output: [
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-af',
      filters.join(','),
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-t',
      secs(outputMs),
    ],
  };
}
