/** A rendered data row's vertical extent in scroll-content pixels, with its 0-based position in the list. */
export interface RowEdge {
  index: number;
  top: number;
  bottom: number;
}

/** Data rows are `aria-rowindex` 2 and up; 1 is the header. */
const FIRST_DATA_ROWINDEX = 2;

/** Every rendered data row's real edges: rows wrap, so their heights differ and a count times one height drifts. */
export function readRowEdges(scroller: HTMLElement): RowEdge[] {
  const origin = scroller.getBoundingClientRect().top - scroller.scrollTop;
  const edges: RowEdge[] = [];
  for (const row of scroller.querySelectorAll<HTMLElement>('[aria-rowindex]')) {
    const index = Number(row.getAttribute('aria-rowindex')) - FIRST_DATA_ROWINDEX;
    if (!Number.isInteger(index) || index < 0) continue;
    const box = row.getBoundingClientRect();
    // why: a hidden or not yet laid out row has no height, and its edges say nothing about where now is.
    if (box.height <= 0) continue;
    edges.push({ index, top: box.top - origin, bottom: box.bottom - origin });
  }
  return edges.sort((a, b) => a.index - b.index);
}

/**
 * Where the line between the reached rows and the upcoming ones sits: the top of the first upcoming row, else the
 * bottom of the last reached one. Undefined when neither is rendered, so the caller keeps its estimate.
 */
export function boundaryTop(edges: readonly RowEdge[], reached: number): number | undefined {
  if (reached <= 0) return undefined;
  const next = edges.find((edge) => edge.index === reached);
  if (next) return next.top;
  return edges.find((edge) => edge.index === reached - 1)?.bottom;
}

/**
 * How many entries are reached when the line is at content `y`: the nearest rendered row boundary. Undefined when `y`
 * is outside the rendered rows, so the caller falls back to its estimate.
 */
export function countAtEdges(edges: readonly RowEdge[], y: number): number | undefined {
  const first = edges[0];
  const last = edges.at(-1);
  if (!first || !last || y < first.top || y > last.bottom) return undefined;
  let best: { count: number; distance: number } | undefined;
  const consider = (count: number, at: number) => {
    const distance = Math.abs(y - at);
    if (!best || distance < best.distance) best = { count, distance };
  };
  for (const edge of edges) {
    consider(edge.index, edge.top);
    consider(edge.index + 1, edge.bottom);
  }
  return best?.count;
}

/** The rendered row top nearest `desired` (a scroll offset), so no row is left half under the sticky header. */
export function snapToRowTop(edges: readonly RowEdge[], desired: number, header: number): number | undefined {
  let best: number | undefined;
  for (const edge of edges) {
    const scrollTop = edge.top - header;
    if (best === undefined || Math.abs(scrollTop - desired) < Math.abs(best - desired)) best = scrollTop;
  }
  return best === undefined ? undefined : Math.max(0, best);
}

/** Keep now one third down the space below the header, with a whole row at the top. */
export function followOffset(edges: readonly RowEdge[], divider: number, viewport: number, header: number, rowHeight: number, max: number) {
  const desired = divider - header - (viewport - header) / 3;
  if (desired <= 0) return 0;
  if (desired >= max) return max;
  // why: a far seek can put the target outside the rendered window. Scroll there first so those rows mount.
  const first = edges[0];
  const last = edges.at(-1);
  const rendered = first && last && first.top <= desired + header && desired + header <= last.bottom;
  const snapped = rendered ? snapToRowTop(edges, desired, header) : undefined;
  return Math.min(max, snapped ?? Math.round(desired / rowHeight) * rowHeight);
}
