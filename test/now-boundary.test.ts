import { describe, expect, it } from 'vitest';

import { boundaryTop, countAtEdges, snapToRowTop, type RowEdge } from '../src/client/viewer/now-boundary.ts';

// why: row 1 wraps to two lines, so the rows are 30, 60 and 30 px tall below a 28 px header.
const edges: RowEdge[] = [
  { index: 0, top: 28, bottom: 58 },
  { index: 1, top: 58, bottom: 118 },
  { index: 2, top: 118, bottom: 148 },
];

describe('the now boundary', () => {
  it('sits at the top of the first upcoming row even when earlier rows are taller than the first', () => {
    expect(boundaryTop(edges, 2)).toBe(118);
  });

  it('sits at the bottom of the last row once everything is reached', () => {
    expect(boundaryTop(edges, 3)).toBe(148);
  });

  it('leaves the estimate to the caller when the neighbouring rows are not rendered', () => {
    expect(boundaryTop(edges, 9)).toBeUndefined();
    expect(boundaryTop(edges, 0)).toBeUndefined();
  });

  it('counts the nearest real boundary under a dragged line', () => {
    expect(countAtEdges(edges, 70)).toBe(1);
    expect(countAtEdges(edges, 100)).toBe(2);
  });

  it('gives no count outside the rendered rows', () => {
    expect(countAtEdges(edges, 400)).toBeUndefined();
  });

  it('snaps a scroll target to a row top so no row is cut under the header', () => {
    expect(snapToRowTop(edges, 40, 28)).toBe(30);
  });
});
