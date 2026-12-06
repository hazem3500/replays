import { useEffect, useRef } from 'react';

/** A sideways swipe at least this long (px), and twice as wide as it is tall, moves to the next or previous run. */
const DISTANCE = 64;
/** A swipe slower than this (ms) is a drag or a read, not a flick between runs. */
const WITHIN_MS = 600;

/**
 * Phones in a suite: a sideways swipe across the player moves to the next run (swipe left) or the previous one
 * (swipe right), the same steps J and Shift+J take on a keyboard.
 */
export function useRunSwipe(enabled: boolean, onSwipe: (step: 1 | -1) => void) {
  const latest = useRef(onSwipe);
  useEffect(() => {
    latest.current = onSwipe;
  });
  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number; t: number } | undefined;
    // why: touch events, not pointer events: the browser cancels a pointer once it reads the gesture as a pan.
    const begin = (event: TouchEvent) => {
      const touch = event.touches[0];
      const onStage = event.target instanceof Element && event.target.closest('.player-stage');
      start = touch && event.touches.length === 1 && onStage ? { x: touch.clientX, y: touch.clientY, t: event.timeStamp } : undefined;
    };
    const end = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      const from = start;
      start = undefined;
      if (!touch || !from || event.timeStamp - from.t > WITHIN_MS) return;
      const dx = touch.clientX - from.x;
      const dy = touch.clientY - from.y;
      if (Math.abs(dx) < DISTANCE || Math.abs(dx) < Math.abs(dy) * 2) return;
      latest.current(dx < 0 ? 1 : -1);
    };
    window.addEventListener('touchstart', begin, { passive: true });
    window.addEventListener('touchend', end, { passive: true });
    return () => {
      window.removeEventListener('touchstart', begin);
      window.removeEventListener('touchend', end);
    };
  }, [enabled]);
}
