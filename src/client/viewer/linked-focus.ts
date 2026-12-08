import { useSyncExternalStore } from 'react';

/** Where a piece of evidence came from; the scrubber and the panels each skip echoing their own hover back. */
export type LinkedSource = 'network' | 'console' | 'beat' | 'step' | 'scrubber' | 'flag';

/**
 * Transient focus shared by the evidence views: hovering a request, a console line or a story beat names a moment
 * (and, when it has one, the element it touched). The scrubber marks that moment and the stage outlines the element;
 * hovering the scrubber names the moment back so the rows near it light up. It never seeks and never persists.
 */
export interface LinkedFocus {
  at: number;
  source: LinkedSource;
  /** The element the evidence touched, outlined on the stage while the same snapshot is on screen. */
  selector?: string;
  /** The row that set it (a request id, a console index), so that row stays lit while the pointer is on it. */
  id?: string;
}

/** How close (ms) a row's moment must be to the focused one to light up. */
export const LINKED_WINDOW_MS = 400;

type Listener = () => void;
const listeners = new Set<Listener>();
let current: LinkedFocus | null = null;

/** Sets (or clears, with null) the shared focus; equal values notify nobody. */
export function setLinkedFocus(next: LinkedFocus | null) {
  if (next === current) return;
  if (
    next &&
    current &&
    next.at === current.at &&
    next.source === current.source &&
    next.selector === current.selector &&
    next.id === current.id
  )
    return;
  current = next;
  for (const listener of listeners) listener();
}

/** Clears the focus only if `source` set it, so one view's leave never wipes another's hover. */
export function clearLinkedFocus(source: LinkedSource) {
  if (current?.source === source) setLinkedFocus(null);
}

export function getLinkedFocus() {
  return current;
}

export function subscribeLinkedFocus(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLinkedFocus() {
  return useSyncExternalStore(subscribeLinkedFocus, getLinkedFocus, () => null);
}

/**
 * Index of the entry nearest `at` within `window` ms (entries sorted or not), or -1. Rows use it to light the one the
 * scrubber is pointing at.
 */
export function nearestAt(times: readonly number[], at: number | null, window: number) {
  if (at === null) return -1;
  let best = -1;
  let gap = window;
  for (const [index, time] of times.entries()) {
    const distance = Math.abs(time - at);
    if (distance <= gap) {
      best = index;
      gap = distance;
    }
  }
  return best;
}

/**
 * Index of the entry nearest the shared focus (within `window` ms), when a view other than `own` set it; -1 otherwise.
 * Re-renders only when that index changes, so a scrubber hover sweeping across a list costs one render per row change.
 */
export function useLinkedNearest(times: readonly number[], window: number, own: LinkedSource) {
  const index = () => {
    if (!current || current.source === own) return -1;
    return nearestAt(times, current.at, window);
  };
  return useSyncExternalStore(subscribeLinkedFocus, index, () => -1);
}

/**
 * The selector of the step that most likely caused something at `at`: the last step with a selector at or before it,
 * no more than `within` ms earlier. Requests and console lines have no element of their own; this names one.
 */
export function causeSelector(steps: readonly { at: number; selector?: string | undefined }[], at: number, within = 3000) {
  let found: string | undefined;
  for (const step of steps) {
    if (step.at > at) break;
    if (step.selector && at - step.at <= within) found = step.selector;
  }
  return found;
}
