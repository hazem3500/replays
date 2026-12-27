import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { CompareSession } from '../compare/session.ts';
import type { CompareTile } from '../compare/tiles.ts';

/** One session per comparison page, on one run's timeline in Single and on the longest run's otherwise; the clock holds nothing until tiles mount, so it needs no other cleanup. */
export function useCompareSession(
  tiles: readonly CompareTile[],
  focus: string,
  /** Where a shared link opens: shared time, or (`own`) a moment on the focused run's own clock such as a `#step-n`. */
  initial: { at: number; own: boolean } | undefined,
  /** Single layout: the focused run's own length is the timeline and switching runs restarts the playhead (Grid/Spotlight keep the shared time). */
  single = false,
) {
  const [session] = useState(() => {
    const created = new CompareSession(tiles, focus);
    if (single) created.clock.setScope(focus);
    if (initial?.at) created.clock.seekWhenReady(initial.own ? created.clock.sharedTime(focus, initial.at) : initial.at);
    return created;
  });
  const previousFocus = useRef(focus);
  const membership = tiles.map((tile) => tile.id).join(',');
  const previousMembership = useRef(membership);
  // why: before paint, so the transport and inspector never draw a frame for the previous set or focus.
  useLayoutEffect(() => session.sync(tiles, single ? focus : undefined), [session, tiles, single, focus]);
  useLayoutEffect(() => {
    const switched = previousFocus.current !== focus;
    const sameMembers = previousMembership.current === membership;
    previousFocus.current = focus;
    previousMembership.current = membership;
    session.focus(focus, switched && single && sameMembers);
  }, [session, focus, single, membership]);
  useEffect(() => () => session.clock.pause(), [session]);
  return session;
}
