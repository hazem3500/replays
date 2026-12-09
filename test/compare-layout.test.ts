import { describe, expect, it } from 'vitest';

import { bestGrid, CAPTION_ROW, gridRects, placementsFor, spotlightRects } from '../src/client/compare/layout.ts';
import { glideFrom } from '../src/client/compare/motion.ts';
import { fillViewport } from '../src/client/timeline.ts';

describe('compare layout', () => {
  it('picks the grid that gives each tile the most area', () => {
    expect(bestGrid(2, { width: 1200, height: 600 }, 16 / 10)).toMatchObject({ columns: 2, rows: 1 });
    expect(bestGrid(4, { width: 1200, height: 750 }, 16 / 10)).toMatchObject({ columns: 2, rows: 2 });
    expect(bestGrid(9, { width: 1200, height: 750 }, 16 / 10)).toMatchObject({ columns: 3, rows: 3 });
    expect(bestGrid(3, { width: 400, height: 900 }, 16 / 10)).toMatchObject({ columns: 1, rows: 3 });
  });

  it('fills the stage with equal cells and centres a short last row', () => {
    const rects = gridRects(5, { width: 1200, height: 700 }, 1.6);
    const [first, , third, fourth, last] = rects;
    expect(first).toMatchObject({ x: 0, y: 0 });
    expect((third?.x ?? 0) + (third?.width ?? 0)).toBeCloseTo(1200);
    expect((last?.y ?? 0) + (last?.height ?? 0)).toBeCloseTo(700);
    const lastRowWidth = (last?.x ?? 0) + (last?.width ?? 0) - (fourth?.x ?? 0);
    expect(fourth?.x).toBeCloseTo((1200 - lastRowWidth) / 2);
  });

  it('narrows cells on a wide, short stage so each recording fills its width with no side bars', () => {
    const viewport = { width: 1280, height: 800 };
    const rects = gridRects(4, { width: 1160, height: 409 }, viewport.width / viewport.height);
    const [first, second] = rects;
    if (!first || !second) throw new Error('Expected a row of two cells');
    expect(first.width).toBeLessThan((1160 - 8) / 2);
    expect(second.x - (first.x + first.width)).toBeCloseTo(8);
    expect(first.x).toBeCloseTo(1160 - (second.x + second.width));
    expect(fillViewport({ width: first.width, height: first.height - CAPTION_ROW }, viewport).x).toBe(0);
  });

  it('puts the spotlight strip beside a wide stage and under a tall one', () => {
    const [a, b, hero, c] = spotlightRects(4, 2, { width: 1400, height: 700 }, 1.6);
    expect(hero?.role).toBe('spotlight');
    for (const strip of [a, b, c]) expect(strip?.x).toBeGreaterThan(hero?.x ?? Infinity);
    const [top, ...rest] = spotlightRects(4, 0, { width: 600, height: 900 }, 1.6);
    for (const strip of rest) expect(strip.y).toBeGreaterThan((top?.y ?? 0) + (top?.height ?? Infinity));
  });

  it('gives the focused tile the whole stage in single and hides the others where the grid has them', () => {
    const box = { width: 1000, height: 600 };
    const single = placementsFor({ layout: 'single', count: 3, focus: 1, box, aspect: 1.6 });
    const grid = placementsFor({ layout: 'grid', count: 3, focus: 1, box, aspect: 1.6 });
    expect(single[1]).toEqual({ x: 0, y: 0, width: 1000, height: 600, role: 'single' });
    expect(single[0]).toEqual({ ...grid[0], role: 'hidden' });
    expect(single[2]?.role).toBe('hidden');
  });

  it('spotlights the focused tile', () => {
    const placements = placementsFor({ layout: 'spotlight', count: 3, focus: 2, box: { width: 1400, height: 700 }, aspect: 1.6 });
    expect(placements.map((item) => item.role)).toEqual(['strip', 'strip', 'spotlight']);
  });

  it('places nothing before the stage is measured', () => {
    expect(placementsFor({ layout: 'grid', count: 2, focus: 0, box: { width: 0, height: 0 }, aspect: 1.6 })).toEqual([]);
  });
});

/** Where the glide puts a point of the tile on screen at the start. */
const screen = (start: ReturnType<typeof glideFrom>, to: { x: number; y: number }, local: { x: number; y: number }) => ({
  x: to.x + start.x + start.scale * local.x,
  y: to.y + start.y + start.scale * local.y,
  });

describe('layout glide', () => {
  const stage = { x: 0, y: 0, width: 1200, height: 700 };
  it('covers the old box with one uniform scale when the page is not known', () => {
    const cell = { x: 600, y: 350, width: 592, height: 350 };
    const start = glideFrom(cell, stage);
    expect(start.scale).toBeCloseTo(0.5);
    expect(start.x).toBe(600);
    expect(start.y).toBe(350);
    expect(start.scale * (stage.width - start.right)).toBeGreaterThanOrEqual(cell.width);
    expect(start.scale * (stage.height - start.bottom)).toBeCloseTo(cell.height);
  });

  it('carries the page from where it was to where it lands, keeping the frame on the old box', () => {
    const cell = { x: 10, y: 10, width: 400, height: 300 };
    const from = { x: 10, y: 10, width: 400, height: 300 };
    const to = { x: 400, y: 20, width: 380, height: 285 };
    const start = glideFrom(cell, stage, { from, to });
    expect(start.scale).toBeCloseTo(400 / 380);
    const corner = screen(start, stage, { x: to.x - stage.x, y: to.y - stage.y });
    expect(corner.x).toBeCloseTo(from.x);
    expect(corner.y).toBeCloseTo(from.y);
    // the clip's top left lands on the old frame's top left
    const clip = screen(start, stage, { x: start.left, y: start.top });
    expect(clip.x).toBeCloseTo(cell.x);
    expect(clip.y).toBeCloseTo(cell.y);
    expect(start.scale * (stage.width - start.left - start.right)).toBeCloseTo(cell.width);
    expect(start.scale * (stage.height - start.top - start.bottom)).toBeCloseTo(cell.height);
  });

  it('has nothing to glide for an empty box', () => {
    expect(glideFrom({ ...stage, width: 0 }, stage)).toMatchObject({ scale: 1, x: 0, y: 0, right: 0, bottom: 0 });
    expect(glideFrom(stage, { ...stage, height: 0 })).toMatchObject({ scale: 1 });
  });
});
