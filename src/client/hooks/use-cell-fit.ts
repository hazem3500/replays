import { type RefObject, useLayoutEffect } from 'react';

/**
 * What must fit: everything but screen-reader text, marks drawn on a lane (which may sit on its edge by design) and
 * recording names, which end in an ellipsis and carry the whole name as their title.
 */
const PIECES = '*:not(.sr-only, .ct-name, .ct-name *, [aria-hidden="true"] *)';

/**
 * True when some cell's content runs past its own content box, into its padding or the next column.
 * why: a table cell's scroll width leaves out its end padding, so each piece's edge is compared instead.
 */
function overflows(table: HTMLElement) {
  for (const cell of table.querySelectorAll<HTMLElement>('th, td')) {
    const style = getComputedStyle(cell);
    const right = cell.getBoundingClientRect().right - Number.parseFloat(style.paddingRight) - Number.parseFloat(style.borderRightWidth);
    for (const piece of cell.querySelectorAll<HTMLElement>(PIECES)) {
      const box = piece.getBoundingClientRect();
      if (box.width && (box.right > right + 0.5 || piece.scrollWidth > piece.clientWidth + 0.5)) return true;
    }
  }
  return false;
}

/** The table's tallest heading row (its first cell heads a column) and its tallest other row, in whole pixels. */
export interface TableRows {
  head: number;
  metric: number;
}

function tallest(table: HTMLElement): TableRows {
  const rows = { head: 0, metric: 0 };
  for (const row of table.querySelectorAll<HTMLTableRowElement>('tr')) {
    const kind = row.cells[0]?.getAttribute('scope') === 'col' ? 'head' : 'metric';
    rows[kind] = Math.max(rows[kind], Math.ceil(row.getBoundingClientRect().height));
  }
  return rows;
}

/**
 * Takes the fewest of `levels` steps that let every cell of the table show its content whole, and writes them to the
 * table's `data-fit` as a space-separated list ("1 2"), outside React, for CSS to match with `[data-fit~="2"]`. Each
 * step gives way a little more, so a narrow column folds its content onto more lines instead of clipping a number. It
 * measures again when the table changes width, when `content` changes, and once the fonts arrive, and tells `onRows`
 * how tall the rows came out when that changed, so a layout planning around the table can count them.
 */
export function useCellFit(target: RefObject<HTMLElement | null>, levels: number, content: string, onRows?: (rows: TableRows) => void) {
  useLayoutEffect(() => {
    const table = target.current;
    // why: a table without content has nothing to fit.
    if (!table || content === '') return;
    let width = -1;
    let reported = '';
    const fit = (force = false) => {
      const next = table.clientWidth;
      // why: a step that wraps changes the table's height, never its width, so a height change must not measure again.
      if (!force && next === width) return;
      width = next;
      const steps: number[] = [];
      table.setAttribute('data-fit', '');
      for (let level = 1; level <= levels && overflows(table); level += 1) {
        steps.push(level);
        table.setAttribute('data-fit', steps.join(' '));
      }
      const rows = tallest(table);
      const key = `${rows.head} ${rows.metric}`;
      if (key === reported) return;
      reported = key;
      onRows?.(rows);
    };
    fit(true);
    const observer = new ResizeObserver(() => fit());
    observer.observe(table);
    let live = true;
    void document.fonts?.ready.then(() => {
      if (live) fit(true);
    });
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [target, levels, content, onRows]);
}
