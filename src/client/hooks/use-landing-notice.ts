import { useEffect, useState } from 'react';

import type { Playback } from '../player.ts';

/** The notice leaves on its own after this long. */
const NOTICE_MS = 9000;

/** True until the person plays, seeks or waits: the "opened at the failure" notice is for the first look only. */
export function useLandingNotice(player: Pick<Playback, 'subscribeSeek' | 'subscribeState' | 'getState'>, active: boolean) {
  const [open, setOpen] = useState(active);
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
  return open && active;
}
