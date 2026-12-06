import { useEffect, useState } from 'react';

import type { Playback } from '../player.ts';

/**
 * why: the notice fades out on its own after about 4 s (story-card.css) and closes when that fade ends; this is the
 * backstop for a page whose animations never run.
 */
const NOTICE_MS = 9000;

/**
 * Open until the person plays, seeks or waits: the "opened at the failure" notice is for the first look only. `close`
 * ends it early, as its fade-out finishes.
 */
export function useLandingNotice(player: Pick<Playback, 'subscribeSeek' | 'subscribeState' | 'getState'>, active: boolean) {
  const [open, setOpen] = useState(active);
  const dismiss = () => setOpen(false);
  useEffect(() => {
    if (!active) return;
    const close = () => setOpen(false);
    const timer = setTimeout(close, NOTICE_MS);
    const offSeek = player.subscribeSeek(close);
    const offState = player.subscribeState(() => {
      if (player.getState().status === 'playing') close();
    });
    return () => {
      clearTimeout(timer);
      offSeek();
      offState();
    };
  }, [player, active]);
  return { open: open && active, close: dismiss };
}
