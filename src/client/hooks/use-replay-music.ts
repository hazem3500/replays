import { useEffect, useRef } from 'react';

import { clockMoved, type MusicAnchor, type MusicClock, musicJumped, musicTarget, trackSeconds } from '../playback/music-sync.ts';
import { soundAllowed } from '../playback/sound-consent.ts';
import type { Playback } from '../playback/types.ts';

export interface ReplayMusicOptions {
  clock: MusicClock;
  /** Linear gain, 0 to 1. */
  volume: number;
  muted: boolean;
  /** The editor's preview: every start there is the person's own, so it needs no consent. */
  always?: boolean;
}

/** True where the page cannot set an element's volume (iOS): the gain then has to run through Web Audio. */
function volumeIsFixed() {
  const probe = document.createElement('audio');
  probe.volume = 0.5;
  return probe.volume !== 0.5;
}

/**
 * Returns a ref that keeps its `<audio>` under the replay: it sounds only while `player` plays and the person has allowed
 * sound (sound-consent.ts), sits at the output time of the playhead, runs in real time whatever the replay's speed, and
 * takes its gain (volume, closing fade, mute) from the playhead. Only a real jump moves it (music-sync.ts musicJumped):
 * a seek, or an edit that moves the playhead in the finished video.
 */
export function useReplayMusic(player: Playback, options: ReplayMusicOptions) {
  const audio = useRef<HTMLAudioElement>(null);
  const latest = useRef(options);
  const resync = useRef<(moved: boolean) => void>(undefined);
  useEffect(() => {
    const previous = latest.current.clock;
    latest.current = options;
    // why: an edit made during playback puts the playhead elsewhere in the finished video, and the export follows it.
    resync.current?.(clockMoved(previous, options.clock, player.getTime()));
  });
  useEffect(() => {
    const element = audio.current;
    if (!element) return;
    let anchor: MusicAnchor | undefined;
    let disposed = false;
    let context: AudioContext | undefined;
    let gainNode: GainNode | undefined;
    const fixed = volumeIsFixed();
    const route = () => {
      if (!fixed || context || typeof AudioContext === 'undefined') return;
      const created = new AudioContext();
      context = created;
      void created.resume().then(() => {
        // why: a context that never runs would swallow the track; the element then keeps playing directly.
        if (disposed || created.state !== 'running') return;
        gainNode = created.createGain();
        created.createMediaElementSource(element).connect(gainNode).connect(created.destination);
        sync(false);
      });
    };
    const sync = (seeked: boolean) => {
      const { clock, volume, muted, always } = latest.current;
      const state = player.getState();
      const target = musicTarget({
        status: state.status,
        time: player.getTime(),
        clock,
        volume,
        muted,
        allowed: always === true || soundAllowed(player),
      });
      element.dataset.gain = target.gain.toFixed(3);
      element.muted = muted;
      if (gainNode) gainNode.gain.value = target.gain;
      else if (!fixed) element.volume = target.gain;
      if (!target.playing) {
        if (!element.paused) element.pause();
        anchor = undefined;
        return;
      }
      const now = performance.now();
      if (element.paused || (seeked && musicJumped(anchor, target.output, now))) {
        element.currentTime = trackSeconds(target.output, element.duration);
        anchor = { wall: now, output: target.output };
      }
      if (element.paused) {
        route();
        element.play().catch(() => {});
      }
    };
    resync.current = sync;
    // why: a track that started before its length was known could not be placed; place it once it is.
    const onReady = () => {
      anchor = undefined;
      sync(true);
    };
    element.addEventListener('loadedmetadata', onReady);
    sync(false);
    const stops = [
      player.subscribeSeek(() => sync(true)),
      player.subscribeState(() => sync(false)),
      player.subscribeTime(() => sync(false)),
    ];
    return () => {
      disposed = true;
      resync.current = undefined;
      element.removeEventListener('loadedmetadata', onReady);
      for (const stop of stops) stop();
      element.pause();
      void context?.close().catch(() => {});
    };
  }, [player]);
  return audio;
}
