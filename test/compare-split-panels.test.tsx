// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { splitsPanels } from '@/compare/layout.ts';
import { CarriedFilters, createFilterCarry, useCarriedFilter } from '@/viewer/carried-filters.ts';
import { SharedFilterScope } from '@/viewer/SplitPanels.tsx';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

describe('split panels decision', () => {
  it('splits only wide, with more than one recording, outside the single layout', () => {
    expect(splitsPanels({ wide: true, layout: 'grid', count: 2 })).toBe(true);
    expect(splitsPanels({ wide: true, layout: 'spotlight', count: 3 })).toBe(true);
    expect(splitsPanels({ wide: false, layout: 'grid', count: 2 })).toBe(false);
    expect(splitsPanels({ wide: true, layout: 'single', count: 2 })).toBe(false);
    expect(splitsPanels({ wide: true, layout: 'grid', count: 1 })).toBe(false);
  });
});

function Probe({ name }: { name: string }) {
  const [text, setText] = useCarriedFilter('consoleText', '');
  return (
    <button type="button" data-testid={name} onClick={() => setText('boom')}>
      {text}
    </button>
  );
}

let host: HTMLDivElement;
let root: Root;

const read = (name: string) => host.querySelector(`[data-testid="${name}"]`)?.textContent;
const click = (name: string) => act(() => host.querySelector<HTMLElement>(`[data-testid="${name}"]`)?.click());

describe('shared filters across split columns', () => {
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('applies a filter set in one column to the other', () => {
    act(() =>
      root.render(
        <SharedFilterScope active>
          <Probe name="a" />
          <Probe name="b" />
        </SharedFilterScope>,
      ),
    );
    click('a');
    expect([read('a'), read('b')]).toEqual(['boom', 'boom']);
  });

  it('restores the latest unsplit filter when split columns remount', () => {
    const carry = createFilterCarry();
    const render = (active: boolean) =>
      act(() =>
        root.render(
          <CarriedFilters value={carry}>
            <SharedFilterScope active={active}>
              <Probe key={String(active)} name="a" />
              {active && <Probe name="b" />}
            </SharedFilterScope>
          </CarriedFilters>,
        ),
      );
    render(true);
    render(false);
    click('a');
    render(true);
    expect([read('a'), read('b')]).toEqual(['boom', 'boom']);
  });

  it('keeps each panel on its own filters when the scope is inactive', () => {
    act(() =>
      root.render(
        <SharedFilterScope active={false}>
          <Probe name="a" />
          <Probe name="b" />
        </SharedFilterScope>,
      ),
    );
    click('a');
    expect([read('a'), read('b')]).toEqual(['boom', '']);
  });
});
