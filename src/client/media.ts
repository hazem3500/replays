import { useSyncExternalStore } from 'react';

/** Phones and short landscape screens: the viewer stacks into one scrolling column (styles.css uses the same query). */
export const STACKED_QUERY = '(max-width: 840px), (max-height: 560px)';

/** Whether a media query matches, following changes. A server render (and the hydration that follows it) sees `false`. */
export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const list = matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => matchMedia(query).matches,
    () => false,
  );
}

/**
 * Phones (portrait ≤ 720 px, or landscape ≤ 520 px tall): the viewer becomes a fixed
 * app shell — compact topbar, player, transport and one tabbed panel — and the page never scrolls.
 */
export const MOBILE_QUERY = '(max-width: 720px), (max-height: 520px)';

/** Portrait phones: the inspector is a bottom sheet over the player (styles.css uses the same query). */
export const SHEET_QUERY = '(max-width: 720px) and (orientation: portrait)';

/** Below this the story card sits under the player, compact, instead of in a column beside it (story-card.css). */
export const NARROW_STORY_QUERY = '(max-width: 1023px)';

/** Wide screens open the steps rail unless the person folded it: the player keeps its room beside 300 px of steps. */
export const WIDE_RAIL_QUERY = '(min-width: 1440px)';

/** Whether the steps rail starts open where nothing is stored: a view that opens it, or a collapsing one on a wide screen. */
export function railOpensByDefault(steps: 'open' | 'collapsed' | 'hidden') {
  if (steps !== 'collapsed') return steps === 'open';
  return typeof matchMedia !== 'undefined' && matchMedia(WIDE_RAIL_QUERY).matches;
}

/**
 * The steps rail's opening for a view: a view that opens on the failure tells the steps as a story beside the player,
 * so its rail stays closed where nothing is stored. The viewer and its loading skeleton both read this.
 */
export function railStepsFor(view: { openAt?: string | undefined; steps?: 'open' | 'collapsed' | 'hidden' | undefined }) {
  const steps = view.steps ?? 'collapsed';
  return view.openAt === 'first-error' && steps === 'collapsed' ? 'hidden' : steps;
}
