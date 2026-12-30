// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Numbers } from '../src/client/viewer/overview/glance/Numbers.tsx';
import type { GlanceSide } from '../src/client/viewer/overview/glance/content.ts';
import type { MetricRow } from '../src/client/viewer/overview/glance/metrics.ts';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

class TestResizeObserver implements ResizeObserver {
  static observed: Element[] = [];
  observe(target: Element) {
    TestResizeObserver.observed.push(target);
  }
  unobserve() {}
  disconnect() {}
}

const sides: GlanceSide[] = ['main', 'candidate'].map((name, index) => ({
  id: name,
  name: `${name} recording with long shared name`,
  colour: index + 1,
  baseline: index === 0,
  focused: index === 0,
  duration: 1000,
  facts: [],
  data: { steps: [], requests: [], console: [] },
}));

const row: MetricRow = {
  id: 'written',
  label: 'Written result',
  live: false,
  cells: [{ key: 'run', side: 'run', text: '1' }],
};

describe('overview table fitting', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    TestResizeObserver.observed = [];
    vi.stubGlobal('ResizeObserver', TestResizeObserver);
    Object.defineProperty(HTMLTableElement.prototype, 'clientWidth', { configurable: true, get: () => 100 });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('shows shortened column names after rows arrive following an empty render', () => {
    act(() => root.render(<Numbers rows={[]} sides={sides} players={new Map()} />));
    expect(host.querySelector('[data-testid="glance-numbers"]')).toBeNull();
    expect(TestResizeObserver.observed).toHaveLength(0);
    act(() =>
      root.render(
        <Numbers
          rows={[{ ...row, cells: sides.map((entry) => ({ key: entry.id, side: entry.id, text: '1' })) }]}
          sides={sides}
          players={new Map()}
        />,
      ),
    );
    expect(host.querySelector('.ct-name')?.textContent).toContain('…');
    expect(TestResizeObserver.observed).toContain(host.querySelector('[data-testid="glance-numbers"]'));
  });
});
