// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { splitsPanels } from '@/compare/layout.ts';
import { markFocus, statusCounts } from '@/viewer/network/model.ts';
import { NetworkToolbar } from '@/viewer/network/NetworkToolbar.tsx';
import { ConsoleToolbar } from '@/viewer/console/ConsoleToolbar.tsx';
import { focusTests, mergeFocus } from '../src/shared/run-focus.ts';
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

describe('focus markers across compared runs', () => {
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  const pr = [{ panel: 'network' as const, match: 'GET /sources' }];
  const baseline = [
    { panel: 'network' as const, match: 'GET /sources' },
    { panel: 'console' as const, match: 'boom' },
  ];
  const row = { id: 'n1', entry: { method: 'GET', url: 'https://x.test/api/sources' } } as never;

  it('merges every run markers once, so the baseline marks what the PR run points at', () => {
    const merged = mergeFocus([pr, undefined, baseline]);
    expect(merged).toHaveLength(2);
    const [marked] = markFocus([row], focusTests(merged));
    expect(marked?.focus?.match).toBe('GET /sources');
    expect(statusCounts([marked as never]).focus).toBe(1);
  });

  it('shows the Focus chip at 0 only when another compared run has markers', () => {
    const counts = { all: 1, focus: 0, failed: 0, slow: 0, pending: 0 };
    const levels = { all: 1, focus: 0, error: 0, warn: 0, info: 0, debug: 0 };
    const render = (chip: boolean) => {
      act(() =>
        root.render(
          <>
            <NetworkToolbar
              counts={counts}
              types={[]}
              filter={{ status: 'all', type: 'all', text: '' }}
              shown={1}
              onFilter={() => {}}
              focusChip={chip}
            />
            <ConsoleToolbar counts={levels} level="all" text="" shown={1} onLevel={() => {}} onText={() => {}} focusChip={chip} />
          </>,
        ),
      );
      return [host.querySelector('[data-testid="network-status-focus"]'), host.querySelector('[data-testid="console-level-focus"]')];
    };
    expect(render(false)).toEqual([null, null]);
    const [network, consoleChip] = render(true);
    expect(network?.textContent).toContain('Focus');
    expect(consoleChip?.textContent).toContain('Focus');
  });
});
