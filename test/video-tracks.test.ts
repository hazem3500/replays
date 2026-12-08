import { describe, expect, it } from 'vitest';

import { assertReplayBundle, type ReplayBundle } from '../src/shared/replay.ts';
import { assertVideoTracks, type ReplayVideoTrack, videoClockEvents, videoTrackFile } from '../src/shared/video-tracks.ts';
import { drifted, trackPosition, trackRate, videoTracksLayout } from '../src/client/video-tracks.ts';
import { replay } from './fixtures.ts';

const desktop: ReplayVideoTrack = { id: 'desktop', label: 'Desktop', kind: 'desktop', offset: -500, duration: 3000 };

function withVideos(bundle: ReplayBundle, videos: ReplayVideoTrack[]): ReplayBundle {
  return { ...bundle, meta: { ...bundle.meta, videos } };
}

describe('replay video tracks contract', () => {
  it('accepts a replay that has video tracks and no tab recording', () => {
    expect(() => assertReplayBundle({ ...withVideos(replay(), [desktop]), events: [] })).not.toThrow();
  });

  it('still rejects an empty recording when the replay has no video tracks', () => {
    expect(() => assertReplayBundle({ ...replay(), events: [] })).toThrow('replay.events must contain an rrweb recording');
  });

  it('rejects two tracks with the same id', () => {
    expect(() => assertVideoTracks([desktop, { ...desktop, label: 'Again' }])).toThrow('repeats "desktop"');
  });

  it('rejects a track field the format does not define', () => {
    expect(() => assertVideoTracks([{ ...desktop, src: 'https://example.com/a.mp4' }])).toThrow('unsupported fields');
  });

  it('rejects an offset that is not a finite number', () => {
    expect(() => assertVideoTracks([{ ...desktop, offset: Number.NaN }])).toThrow('offset');
  });

  it('refuses a track id that would leave the replay folder', () => {
    expect(() => videoTrackFile('../replay')).toThrow('video track id');
  });

  it('gives a video-only replay a blank clock that lasts until its longest track ends', () => {
    const events = videoClockEvents({ ...replay().meta, duration: 1000, videos: [{ ...desktop, offset: 200, duration: 4000 }] });
    const start = Date.parse(replay().meta.capturedAt);
    expect(events.map((event) => event.timestamp - start)).toEqual([0, 0, 4200]);
  });
});

describe('video track playback', () => {
  it('holds a track on its first frame before its offset', () => {
    expect(trackPosition({ ...desktop, offset: 1000 }, 400)).toEqual({ phase: 'before', seconds: 0 });
  });

  it('places the replay time inside the track by its offset', () => {
    expect(trackPosition(desktop, 1000)).toEqual({ phase: 'during', seconds: 1.5 });
  });

  it('holds a track on its last frame once it has ended', () => {
    expect(trackPosition(desktop, 2600)).toEqual({ phase: 'after', seconds: 3 });
  });

  it('plays at the skip fast-forward while an idle stretch is skipped', () => {
    expect(trackRate({ speed: 1, skipping: { from: 0, to: 1 } })).toBe(16);
  });

  it('plays at the chosen speed outside a skip', () => {
    expect(trackRate({ speed: 2 })).toBe(2);
  });

  it('lets a fast track wander further before it is moved back', () => {
    expect([drifted(10, 10.5, 1), drifted(10, 10.5, 8)]).toEqual([true, false]);
  });

  it('gives the videos the stage when the replay has no tab recording', () => {
    const bundle = withVideos(replay(), [desktop]);
    expect(videoTracksLayout({ ...bundle, events: videoClockEvents(bundle.meta) })?.layout).toBe('only');
  });

  it('puts the videos beside a tab recording', () => {
    expect(videoTracksLayout(withVideos(replay(), [desktop]))?.layout).toBe('side');
  });
});
