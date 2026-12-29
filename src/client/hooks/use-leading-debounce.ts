import { useEffect, useRef } from 'react';

/**
 * Runs a task at once when nothing ran in the last `ms`, and otherwise keeps only the latest task for when that quiet
 * period ends. A click acts straight away; a burst of keystrokes costs one run per period. Leaving the page drops
 * what is waiting.
 */
export function useLeadingDebounce(ms: number) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const waiting = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const arm = () => {
    timer.current = setTimeout(() => {
      timer.current = undefined;
      const next = waiting.current;
      waiting.current = undefined;
      if (!next) return;
      next();
      arm();
    }, ms);
  };
  return {
    run: (task: () => void) => {
      if (timer.current !== undefined) {
        waiting.current = task;
        return;
      }
      task();
      arm();
    },
    cancel: () => {
      clearTimeout(timer.current);
      timer.current = undefined;
      waiting.current = undefined;
    },
  };
}
