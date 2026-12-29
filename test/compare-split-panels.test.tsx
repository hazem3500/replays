// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { splitsPanels } from '@/compare/layout.ts';
import { markFocus, statusCounts } from '@/viewer/network/model.ts';
import { NetworkToolbar } from '@/viewer/network/NetworkToolbar.tsx';
import { ConsoleToolbar } from '@/viewer/console/ConsoleToolbar.tsx';
import { focusTests, mergeFocus } from '../src/shared/run-focus.ts';
import { CarriedFilters, createFilterCarry, useCarriedFilter } from '@/viewer/carried-filters.ts';
import { MIN_COLUMN_WIDTH, SharedFilterScope, columnPixels, gridColumns, minColumnsWidth, resizeColumns } from '@/viewer/SplitPanels.tsx';
import { ScopeSwitch } from '@/compare/ScopeSwitch.tsx';
import { compareTiles } from '@/compare/tiles.ts';
import { readSideBySide, readSplitWidths, writeSideBySide, writeSplitWidths } from '@/views/settings.ts';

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
    const counts = { all: 1, focus: 0, failed: 0, slow: 0, pending: 0, '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 };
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

const MESSAGES: Record<string, string[]> = {
  a: ['boom in checkout', 'cart loaded', 'boom again'],
  b: ['cart loaded', 'boom in checkout'],
};

function SearchColumn({ name }: { name: string }) {
  const [text, setText] = useCarriedFilter('consoleText', '');
  const levels = { all: 3, focus: 0, error: 0, warn: 0, info: 3, debug: 0 };
  const shown = (MESSAGES[name] ?? []).filter((message) => message.includes(text)).length;
  return (
    <div data-testid={`column-${name}`}>
      <ConsoleToolbar counts={levels} level="all" text={text} shown={shown} onLevel={() => {}} onText={setText} />
    </div>
  );
}

const column = (name: string) => host.querySelector<HTMLElement>(`[data-testid="column-${name}"]`);
const field = (name: string) => column(name)?.querySelector<HTMLInputElement>('input[type="search"]') ?? null;
const type = (input: HTMLInputElement | null, value: string) =>
  act(() => {
    if (!input) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const render = (active: boolean) =>
  act(() =>
    root.render(
      <SharedFilterScope active={active}>
        <SearchColumn name="a" />
        <SearchColumn name="b" />
      </SharedFilterScope>,
    ),
  );

describe('one search across split columns', () => {
  beforeEach(() => {
    // why: the field's opening animation needs a real layout engine; reduced motion skips it.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduce'),
      addEventListener() {},
      removeEventListener() {},
    }));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('opens in every column, filters them all live and keeps each count', () => {
    render(true);
    act(() => column('a')?.querySelector<HTMLElement>('[data-testid="console-search-toggle"]')?.click());
    expect(field('a')).not.toBeNull();
    expect(field('b')).not.toBeNull();
    expect(document.activeElement).toBe(field('a'));

    type(field('a'), 'boom');
    expect(field('b')?.value).toBe('boom');
    expect(column('a')?.querySelector('.np-shown')?.textContent).toBe('2 messages');
    expect(column('b')?.querySelector('.np-shown')?.textContent).toBe('1 message');
  });

  it('closes and clears everywhere on Escape from any column', () => {
    render(true);
    act(() => column('a')?.querySelector<HTMLElement>('[data-testid="console-search-toggle"]')?.click());
    expect(field('b')).not.toBeNull();
    type(field('b'), 'cart');
    act(() => field('b')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect([field('a'), field('b')]).toEqual([null, null]);
    expect(column('a')?.querySelector('.np-shown')).toBeNull();
    act(() => column('b')?.querySelector<HTMLElement>('[data-testid="console-search-toggle"]')?.click());
    expect([field('a')?.value, field('b')?.value]).toEqual(['', '']);
  });

  it('stays a single search per panel when the columns are not side by side', () => {
    render(false);
    act(() => column('a')?.querySelector<HTMLElement>('[data-testid="console-search-toggle"]')?.click());
    expect(field('a')).not.toBeNull();
    expect(field('b')).toBeNull();
  });
});

describe('resizable compare columns', () => {
  beforeEach(() => localStorage.clear());

  it('moves width only between the two columns either side of a seam', () => {
    const next = resizeColumns([1, 1, 1], 902, 0, 400);
    expect(columnPixels(next, 902).map(Math.round)).toEqual([400, 200, 300]);
    expect(gridColumns(next)).toMatch(/^minmax\(0, [\d.]+fr\) auto minmax\(0, [\d.]+fr\) auto minmax\(0, 1fr\)$/);
  });

  it('gives nine columns the room to each keep their minimum width, so the panel scrolls sideways instead of squeezing them', () => {
    const pixels = columnPixels(
      Array.from({ length: 9 }, () => 1),
      minColumnsWidth(9),
    );
    expect(pixels.every((width) => Math.round(width) === MIN_COLUMN_WIDTH)).toBe(true);
  });

  it('remembers widths per column count and ignores a broken value', () => {
    expect(readSplitWidths(2)).toBeUndefined();
    writeSplitWidths([1.25, 0.75]);
    expect(readSplitWidths(2)).toEqual([1.25, 0.75]);
    expect(readSplitWidths(3)).toBeUndefined();
    localStorage.setItem('replays-compare-split:2', '{nope');
    expect(readSplitWidths(2)).toBeUndefined();
  });

  it('shows the columns side by side until the person turns it off', () => {
    expect(readSideBySide()).toBe(true);
    writeSideBySide(false);
    expect(readSideBySide()).toBe(false);
  });
});

describe('side by side toggle', () => {
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('is a pressed button that flips the choice', () => {
    const changes: boolean[] = [];
    const tiles = compareTiles([
      { id: 'a', name: 'main', bundle: undefined },
      { id: 'b', name: 'PR build', bundle: undefined },
    ]);
    act(() =>
      root.render(<ScopeSwitch tiles={tiles} focus="a" onFocus={() => {}} sideBySide={{ on: true, onChange: (on) => changes.push(on) }} />),
    );
    const toggle = host.querySelector<HTMLButtonElement>('[data-testid="compare-side-by-side"]');
    expect(toggle?.getAttribute('aria-pressed')).toBe('true');
    expect(toggle?.getAttribute('aria-label')).toBe('Side by side');
    act(() => toggle?.click());
    expect(changes).toEqual([false]);
  });
});
