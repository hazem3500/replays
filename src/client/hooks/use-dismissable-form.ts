import { useEffect, useRef } from 'react';

/** A form that opens focused on its first field and closes on Escape; `close` runs when Escape is pressed. */
export function useDismissableForm(open: boolean, close: () => void) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!open) return;
    form.current?.querySelector<HTMLElement>('input, textarea')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);
  return form;
}
