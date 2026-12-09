import type { Rect } from './layout.ts';

/** One duration and curve for everything that changes when the layout does (compare.css reads the same pair). */
export const LAYOUT_MS = 220;
export const LAYOUT_EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';

/** Where a tile starts, relative to its final box: a transform, and the clip that still shows only the old frame. */
export type GlideStart = { x: number; y: number; scale: number; top: number; right: number; bottom: number; left: number };

const NONE: GlideStart = { x: 0, y: 0, scale: 1, top: 0, right: 0, bottom: 0, left: 0 };

const usable = (rect: Rect) => rect.width > 0 && rect.height > 0;

/**
 * How a tile at `to` looks while it still seems to be in `from`. Both frames are in stage pixels. With `page` rects (the
 * recorded page inside each frame, `from` first) the tile is scaled by the one factor that carries the page from where it
 * was to where it lands, so the page slides and shrinks as itself and is never stretched; the clip keeps the frame on the
 * old box. Without them, one uniform scale covers `from`. Gliding to identity lands exactly on the final box.
 */
export function glideFrom(from: Rect, to: Rect, page?: { from: Rect; to: Rect }): GlideStart {
  if (!usable(from) || !usable(to)) return NONE;
  const aligned = page && usable(page.from) && usable(page.to) ? page : undefined;
  const scale = aligned ? aligned.from.width / aligned.to.width : Math.max(from.width / to.width, from.height / to.height);
  // the page's top left in the tile's own pixels, and where on screen it has to start
  const anchor = aligned ? { x: aligned.to.x - to.x, y: aligned.to.y - to.y } : { x: 0, y: 0 };
  const origin = aligned ? { x: aligned.from.x, y: aligned.from.y } : { x: from.x, y: from.y };
  const x = origin.x - to.x - scale * anchor.x;
  const y = origin.y - to.y - scale * anchor.y;
  // the old frame in the tile's own (unscaled) pixels
  const left = (from.x - to.x - x) / scale;
  const top = (from.y - to.y - y) / scale;
  return {
    x,
    y,
    scale,
    top,
    left,
    right: to.width - left - from.width / scale,
    bottom: to.height - top - from.height / scale,
  };
}

export const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
