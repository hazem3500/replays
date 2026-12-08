import { useEffect, useRef } from 'react';

import type { ReplayVideoTrack } from '../../shared/video-tracks.ts';
import type { Playback } from '../playback/types.ts';
import { drifted, trackPosition, trackRate } from '../video-tracks.ts';

/**
 * Returns a ref that keeps its `<video>` on the replay clock: it plays, pauses, seeks and changes speed with `player`, starts when the
 * playhead reaches the track's offset, and is moved back when it drifts. The video's own clock is never the source.
 */
export function useVideoTrackSync(track: ReplayVideoTrack, player: Playback) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const sync = (exact: boolean) => {
      const state = player.getState();
      const position = trackPosition(track, player.getTime());
      const rate = trackRate(state);
      const playing = state.status === 'playing' && position.phase === 'during';
      element.dataset.phase = position.phase;
      if (element.playbackRate !== rate) element.playbackRate = rate;
      // why: while a seek is still decoding, a second one restarts it; a playing video only moves when it has drifted.
      const move = exact || !playing ? element.currentTime !== position.seconds : drifted(element.currentTime, position.seconds, rate);
      if (move && !(playing && element.seeking)) element.currentTime = position.seconds;
      if (playing && element.paused) element.play().catch(() => {});
      if (!playing && !element.paused) element.pause();
    };
    const onReady = () => sync(true);
    sync(true);
    element.addEventListener('loadedmetadata', onReady);
    const stops = [
      player.subscribeSeek(() => sync(true)),
      player.subscribeState(() => sync(false)),
      player.subscribeTime(() => sync(false)),
    ];
    return () => {
      element.removeEventListener('loadedmetadata', onReady);
      for (const stop of stops) stop();
      element.pause();
    };
  }, [track, player]);
  return video;
}
