// @vitest-environment happy-dom
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useCellFit } from '../src/client/hooks/use-cell-fit.ts';
import { Numbers } from '../src/client/viewer/overview/glance/Numbers.tsx';
import type { GlanceSide } from '../src/client/viewer/overview/glance/content.ts';
import type { MetricRow } from '../src/client/viewer/overview/glance/metrics.ts';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

function required<T extends Element>(element: T | null): T {
  if (!element) throw new Error('Expected element to be mounted');
  return element;
}

class TestResizeObserver implements ResizeObserver {
  static observed: Element[] = [];
  observe(target: Element) {
    TestResizeObserver.observed.push(target);
  }
  unobserve() {}
  disconnect() {}
}

function FitTable({ content }: { content: string }) {
  const table = useRef<HTMLTableElement>(null);
  useCellFit(table, 8, content);
  return (
    <table ref={table}>
      <thead>
        <tr>
          <th>
            <span className="sr-only">Long recording name</span>
            <span className="ct-name">
              <span aria-hidden="true">Long recording name</span>
            </span>
          </th>
        </tr>
      </thead>
    </table>
  );
}

const side: GlanceSide = {
  id: 'run',
  name: 'Run',
  colour: 1,
  baseline: false,
  focused: true,
  duration: 1000,
  facts: [],
  data: { steps: [], requests: [], console: [] },
};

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
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('does not fit the table to the full text inside an ellipsized recording name', () => {
    act(() => root.render(<FitTable content="Long recording name" />));
    const cell = required(host.querySelector('th'));
    const name = required(host.querySelector('.ct-name'));
    const text = required(host.querySelector('[aria-hidden="true"]'));
    vi.spyOn(cell, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 0));
    vi.spyOn(name, 'getBoundingClientRect').mockReturnValue(new DOMRect(70, 0, 20, 0));
    vi.spyOn(text, 'getBoundingClientRect').mockReturnValue(new DOMRect(80, 0, 100, 0));
    act(() => root.render(<FitTable content="Changed content" />));
    expect(host.querySelector('table')?.getAttribute('data-fit')).toBe('');
  });

  it('starts observing the numbers table when rows arrive after an empty render', () => {
    act(() => root.render(<Numbers rows={[]} sides={[side]} players={new Map()} />));
    expect(TestResizeObserver.observed).toHaveLength(0);
    act(() => root.render(<Numbers rows={[row]} sides={[side]} players={new Map()} />));
    expect(TestResizeObserver.observed).toContain(host.querySelector('[data-testid="glance-numbers"]'));
  });
});
