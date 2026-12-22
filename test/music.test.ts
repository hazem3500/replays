import { describe, expect, it } from 'vitest';

import { assertReplayEdits, editsVersion, isEmptyEdits, normalizeEdits, type ReplayEdits } from '../src/shared/edits.ts';
import { DEFAULT_MUSIC_VOLUME, musicFade, musicGain, musicOffset, musicVolume, normalizeMusic } from '../src/shared/music.ts';

describe('music timing', () => {
  it('starts the closing fade two seconds before the end of a long video', () => {
    expect(musicFade(20_000)).toEqual({ start: 18_000, duration: 2000 });
  });

  it('fades a short video over its last third so the music still has a body', () => {
    expect(musicFade(3000)).toEqual({ start: 2000, duration: 1000 });
  });

  it('has no fade for an empty video', () => {
    expect(musicFade(0)).toEqual({ start: 0, duration: 0 });
  });

  it('keeps the volume before the fade, ramps down inside it and is silent at the end and after', () => {
    expect(musicGain(10_000, 20_000, 0.8)).toBe(0.8);
    expect(musicGain(19_000, 20_000, 0.8)).toBeCloseTo(0.4);
    expect(musicGain(20_000, 20_000, 0.8)).toBe(0);
    expect(musicGain(25_000, 20_000, 0.8)).toBe(0);
  });

  it('wraps the position in a track that is shorter than the video', () => {
    expect(musicOffset(65_000, 30_000)).toBe(5000);
    expect(musicOffset(30_000, 30_000)).toBe(0);
  });

  it('starts from the top for a time before the start or a track of unknown length', () => {
    expect(musicOffset(-500, 30_000)).toBe(0);
    expect(musicOffset(5000, 0)).toBe(0);
  });

  it('uses the default volume when none is given and clamps one that is out of range', () => {
    expect(musicVolume(undefined)).toBe(DEFAULT_MUSIC_VOLUME);
    expect(musicVolume({})).toBe(DEFAULT_MUSIC_VOLUME);
    expect(musicVolume({ volume: Number.NaN })).toBe(DEFAULT_MUSIC_VOLUME);
    expect(musicVolume({ volume: 2 })).toBe(1);
    expect(musicVolume({ volume: -1 })).toBe(0);
  });

  it('drops the default volume from the stored entry and rounds the rest to two places', () => {
    expect(normalizeMusic({ track: 'calm', volume: DEFAULT_MUSIC_VOLUME })).toEqual({ track: 'calm' });
    expect(normalizeMusic({ track: 'calm', volume: 0.456 })).toEqual({ track: 'calm', volume: 0.46 });
    expect(normalizeMusic({ track: 'calm', volume: 0 })).toEqual({ track: 'calm', volume: 0 });
    expect(normalizeMusic({ track: '' })).toBeUndefined();
  });
});

const base: ReplayEdits = { version: 1, cuts: [] };

describe('music in the edit list', () => {
  it('accepts a track with and without a volume', () => {
    expect(() => assertReplayEdits({ ...base, music: { track: 'calm' } })).not.toThrow();
    expect(() => assertReplayEdits({ ...base, music: { track: 'calm', volume: 0.25 } })).not.toThrow();
  });

  it('still accepts an edit list without music', () => {
    expect(() => assertReplayEdits(base)).not.toThrow();
  });

  it('rejects a track id that is not a lowercase slug', () => {
    for (const track of ['', 'Calm', '-calm', 'a b', 'a'.repeat(65), 7])
      expect(() => assertReplayEdits({ ...base, music: { track } })).toThrow(/music\.track/);
  });

  it('rejects a volume outside 0 to 1', () => {
    for (const volume of [-0.1, 1.1, '0.5', Number.NaN])
      expect(() => assertReplayEdits({ ...base, music: { track: 'calm', volume } })).toThrow(/music\.volume/);
  });

  it('rejects keys the music entry does not have', () => {
    expect(() => assertReplayEdits({ ...base, music: { track: 'calm', loop: true } })).toThrow(/loop/);
  });

  it('counts music as an edit', () => {
    expect(isEmptyEdits(base)).toBe(true);
    expect(isEmptyEdits({ ...base, music: { track: 'calm' } })).toBe(false);
  });

  it('gives each choice of track and volume its own version, so an export is never served for another', () => {
    const versions = [
      editsVersion(base),
      editsVersion({ ...base, music: { track: 'calm' } }),
      editsVersion({ ...base, music: { track: 'bright' } }),
      editsVersion({ ...base, music: { track: 'calm', volume: 0.2 } }),
    ];
    expect(new Set(versions).size).toBe(4);
  });

  it('names the default volume and an absent one the same version', () => {
    expect(editsVersion({ ...base, music: { track: 'calm', volume: DEFAULT_MUSIC_VOLUME } })).toBe(
      editsVersion({ ...base, music: { track: 'calm' } }),
    );
  });

  it('keeps the music entry when the list is normalized', () => {
    expect(normalizeEdits({ ...base, music: { track: 'calm', volume: 0.2 } }).music).toEqual({ track: 'calm', volume: 0.2 });
  });
});
