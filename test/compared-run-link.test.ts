import { describe, expect, it } from 'vitest';

import { comparedRunUrl } from '../src/client/suite/compared-run-link.ts';

const withRange = JSON.stringify({ network: { status: 'all', type: 'all', text: 'api', range: { from: 0, to: 9 } } });
const withoutRange = JSON.stringify({ network: { status: 'all', type: 'all', text: 'api' } });
const href = (to: string) => `/s/suite/r/${to}?view=compare&hidden=z&filters=${encodeURIComponent(withRange)}`;

function move(layout: 'single' | 'grid', to: string, leaveRun: () => string | null) {
  const url = comparedRunUrl({ href: href(to), base: 'https://example.test/', layout, onStage: 'a,b', to, leaveRun });
  return {
    path: url.pathname,
    filters: url.searchParams.get('filters'),
    view: url.searchParams.get('view'),
    hidden: url.searchParams.get('hidden'),
  };
}

describe('comparedRunUrl', () => {
  it('drops the time ranges but keeps the search and every other key when a run outside the stage opens', () => {
    expect(move('grid', 'c', () => withoutRange)).toEqual({ path: '/s/suite/r/c', filters: withoutRange, view: 'compare', hidden: 'z' });
  });

  it('drops the time ranges when the Single layout moves to another run on the stage', () => {
    expect(move('single', 'b', () => withoutRange).filters).toBe(withoutRange);
  });

  it('keeps the filters as they are when the focus moves between runs laid out together', () => {
    let left = false;
    const { filters } = move('grid', 'b', () => {
      left = true;
      return withoutRange;
    });
    expect(filters).toBe(withRange);
    expect(left).toBe(false);
  });

  it('removes the filters key when only ranges were set', () => {
    expect(move('single', 'b', () => null).filters).toBeNull();
  });
});
