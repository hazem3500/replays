import { describe, expect, it } from 'vitest';

import { clockMoved, musicJumped, musicTarget, trackSeconds } from '../src/client/playback/music-sync.ts';

/** A 10 s replay whose second half plays at 2×: 7.5 s of video. */
const clock = { outputMs: 7500, outputAt: (time: number) => (time <= 5000 ? time : 5000 + (time - 5000) / 2) };
const playing = { status: 'playing', clock, volume: 0.5, muted: false, allowed: true } as const;

describe('musicTarget', () => {
  it('stays silent while the replay plays until the person has started it themselves', () => {
    expect(musicTarget({ ...playing, time: 1000, allowed: false }).playing).toBe(false);
  });

  it('stops with the replay', () => {
    expect(musicTarget({ ...playing, time: 1000, status: 'paused' }).playing).toBe(false);
  });

  it('places the track by the finished video, not by the recording', () => {
    expect(musicTarget({ ...playing, time: 8000 }).output).toBe(6500);
  });

  it('plays at the chosen volume away from the end', () => {
    expect(musicTarget({ ...playing, time: 1000 }).gain).toBe(0.5);
  });

  it('fades out over the last two seconds of the video', () => {
    expect(musicTarget({ ...playing, time: 8000 }).gain).toBeCloseTo(0.25);
  });

  it('is over when the video is', () => {
    const target = musicTarget({ ...playing, time: 10_000 });
    expect([target.playing, target.gain]).toEqual([false, 0]);
  });

  it('keeps its place while muted, so unmuting is in time', () => {
    const target = musicTarget({ ...playing, time: 1000, muted: true });
    expect([target.playing, target.gain]).toEqual([true, 0]);
  });
});

describe('musicJumped', () => {
  const anchor = { wall: 1000, output: 2000 };

  it('leaves the track alone when a skipped cut keeps the video continuous', () => {
    expect(musicJumped(anchor, 2600, 1500)).toBe(false);
  });

  it('moves the track when the person seeks somewhere else', () => {
    expect(musicJumped(anchor, 6000, 1500)).toBe(true);
  });

  it('places a track that has not been lined up yet', () => {
    expect(musicJumped(undefined, 0, 0)).toBe(true);
  });
});

/** A finished video `outputMs` long whose first `cut` ms of recording were removed. */
const edited = (cut: number, outputMs: number) => ({ outputMs, outputAt: (time: number) => Math.max(0, time - cut) });

describe('clockMoved', () => {

  it('notices a cut added before the playhead', () => {
    expect(clockMoved(edited(0, 10_000), edited(1000, 9000), 5000)).toBe(true);
  });

  it('notices the video ending elsewhere, which moves the closing fade', () => {
    expect(clockMoved(edited(0, 10_000), edited(0, 8000), 2000)).toBe(true);
  });

  it('ignores a clock rebuilt with the same timeline, as a volume change does', () => {
    expect(clockMoved(edited(1000, 9000), edited(1000, 9000), 5000)).toBe(false);
  });
});

describe('trackSeconds', () => {
  it('loops a track shorter than the video', () => {
    expect(trackSeconds(70_000, 30)).toBe(10);
  });

  it('starts from the top while the length is still unknown', () => {
    expect(trackSeconds(70_000, Number.NaN)).toBe(0);
  });
});
