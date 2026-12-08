import { type RefObject, useEffect, useRef } from 'react';

/**
 * Opening the Network tab with nothing selected selects the first failed request and scrolls it into view, so the
 * answer is on screen without a search. Runs once per mount (the tab's panel mounts when it opens).
 * why: a panel narrower than `sideWidth` shows the detail in place of the list, so there it only scrolls the failed row
 * into view and keeps the list on screen.
 */
export function useFailedRequestOnOpen({
  panel,
  rows,
  selected,
  onSelect,
  sideWidth,
}: {
  panel: RefObject<HTMLElement | null>;
  rows: readonly { id: string; failed: boolean }[];
  selected: string | undefined;
  onSelect: (id?: string, auto?: boolean) => void;
  sideWidth: number;
}) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !rows.length) return;
    done.current = true;
    if (selected) return;
    const failed = rows.find((row) => row.failed);
    if (!failed) return;
    if ((panel.current?.clientWidth ?? 0) >= sideWidth) onSelect(failed.id, true);
    const frame = requestAnimationFrame(() =>
      panel.current?.querySelector(`[data-request-id="${CSS.escape(failed.id)}"]`)?.scrollIntoView({ block: 'nearest' }),
    );
    return () => cancelAnimationFrame(frame);
  }, [panel, rows, selected, onSelect, sideWidth]);
}
