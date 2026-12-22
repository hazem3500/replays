import { useEffect, useRef, useState } from 'react';

import { musicTrackUrl } from '../music.ts';
import type { Playback } from '../playback/types.ts';

/**
 * Listening to a library track before choosing it: one track at a time, at `volume`, with the replay paused so the two
 * never play over each other. Starting the replay, the track ending or the picker closing stops it.
 */
export function useTrackAudition(player: Playback, volume: number) {
  const [playing, setPlaying] = useState<string>();
  const sound = useRef<HTMLAudioElement | undefined>(undefined);
  const stop = () => {
    sound.current?.pause();
    sound.current = undefined;
    setPlaying(undefined);
  };
  useEffect(() => {
    if (sound.current) sound.current.volume = volume;
  }, [volume]);
  useEffect(() => {
    const unsubscribe = player.subscribeState(() => {
      if (player.getState().status !== 'playing' || !sound.current) return;
      sound.current.pause();
      sound.current = undefined;
      setPlaying(undefined);
    });
    return () => {
      unsubscribe();
      sound.current?.pause();
      sound.current = undefined;
    };
  }, [player]);
  return {
    /** The id of the track sounding now. */
    playing,
    toggle(id: string) {
      if (playing === id) return stop();
      sound.current?.pause();
      player.pause();
      const next = new Audio(musicTrackUrl(id));
      next.volume = volume;
      const done = () => {
        if (sound.current === next) stop();
      };
      next.addEventListener('ended', done);
      next.addEventListener('error', done);
      sound.current = next;
      setPlaying(id);
      next.play().catch(done);
    },
  };
}
