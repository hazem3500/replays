// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ViewerSkeleton } from '../src/client/ViewerSkeleton.tsx';
import { viewDefaults } from '../src/client/views/resolve.ts';
import { BUILT_IN_VIEWS } from '../src/shared/views.ts';
import { viewSettingKey } from '../src/client/views/settings.ts';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

let host: HTMLDivElement;
let root: Root;

/** Wide screens: the media query the viewer treats as wide matches. */
function stubWide() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: !query.includes('max-width'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
}

/** The Steps width the skeleton reserves: `0px` is folded. */
function renderSkeleton(comparing?: number) {
  act(() => root.render(<ViewerSkeleton comparing={comparing} />));
  return host.querySelector<HTMLElement>('.workspace')?.style.getPropertyValue('--steps-width') ?? '';
}

function compareFoldsSteps() {
  const compare = BUILT_IN_VIEWS.find((view) => view.id === 'compare');
  if (!compare) throw new Error('missing built-in Compare view');
  return viewDefaults({ view: { ...compare, order: 1 } }).steps === 'collapsed';
}

describe('viewer skeleton Steps state on wide screens', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    history.replaceState(null, '', '/r/one?with=two');
    stubWide();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('a direct comparison folds Steps like the loaded Compare view, with or without tiles', () => {
    expect(compareFoldsSteps()).toBe(true);
    expect(renderSkeleton(2)).toBe('0px');
    expect(renderSkeleton(0)).toBe('0px');
  });

  it("honours the person's saved Steps preference for the Compare view", () => {
    localStorage.setItem(viewSettingKey('compare', 'rail-collapsed'), '0');
    expect(renderSkeleton(2)).toBe('');
  });

  it('a single replay still opens with Steps unfolded', () => {
    history.replaceState(null, '', '/r/one');
    expect(renderSkeleton()).toBe('');
  });
});
