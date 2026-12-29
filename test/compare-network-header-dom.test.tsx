// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PlayerContext, ReplayController } from '@/player.ts';
import { ViewerContext } from '@/viewer/context.ts';
import { CompareSession } from '@/compare/session.ts';
import { compareTiles, isLoaded } from '@/compare/tiles.ts';
import { type InspectorColumn, SharedFilterScope, SplitPanel } from '@/viewer/SplitPanels.tsx';
import { networkViewer, request, waterfallFixture } from './waterfall-fixture.ts';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const runs = ['main', 'candidate', 'beta'].map((id, index) => {
  const bundle = waterfallFixture();
  bundle.meta.id = id;
  bundle.network = [
    request({ id: `${id}-other`, url: 'https://example.com/api/users' }),
    ...(index === 1 ? [] : [request({ id: `${id}-project`, url: 'https://example.com/api/projects' })]),
    ...(index === 2 ? [request({ id: `${id}-preflight`, method: 'OPTIONS' })] : []),
  ];
  bundle.console = [
    { at: 500, level: 'log', message: 'checkout started' },
    ...(index === 0 ? [{ at: 900, level: 'error' as const, message: 'checkout failed' }] : []),
  ];
  return { id, bundle };
});
const player = new ReplayController(runs[0]!.bundle);
const columns = compareTiles(runs)
  .filter(isLoaded)
  .map((tile) => ({ ...tile, focused: tile.id === 'main', player }));
let host: HTMLDivElement;
let root: Root;
const click = (selector: string) => act(() => host.querySelector<HTMLElement>(selector)?.click());
const listed = () =>
  [...host.querySelectorAll('[data-testid="split-column"]')].map((column) => column.querySelectorAll('[data-request-id]').length);
const counts = () => [...host.querySelectorAll('.compare-result-count')].map((count) => count.textContent);
const render = (visible: readonly InspectorColumn[] = columns, panel: 'network' | 'console' = 'network') =>
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <PlayerContext value={player}>
          <ViewerContext value={networkViewer}>
            <SharedFilterScope active>
              <SplitPanel
                panel={panel}
                columns={visible}
                extras={{ sourceBundle: runs[0]!.bundle, timeline: undefined, expandedRequest: undefined }}
              />
            </SharedFilterScope>
          </ViewerContext>
        </PlayerContext>
      </QueryClientProvider>,
    ),
  );
function search(text: string) {
  act(() => {
    const input = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

// why: these regressions would return a toolbar in each column, discard an empty match, or reset filters when a column unmounts.
describe('shared comparison controls', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduce'),
      addEventListener() {},
      removeEventListener() {},
    }));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    render();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('renders one search and one filter set outside the replay columns', () => {
    expect(host.querySelectorAll('input[type="search"]')).toHaveLength(1);
    expect(host.querySelectorAll('[data-testid="network-toolbar"]')).toHaveLength(1);
    expect(host.querySelectorAll('[data-testid="network-timeline-toggle"]')).toHaveLength(1);
    expect(host.querySelector('[data-testid="split-column"] [data-testid="network-toolbar"]')).toBeNull();
  });

  it('filters every replay and leaves an unmatched replay as a quiet line with its own count', () => {
    search('projects');
    expect(listed()).toEqual([1, 0, 2]);
    expect(counts()).toEqual(['1 of 2 requests', '0 of 1 requests', '2 of 3 requests']);
    const empty = host.querySelector('[data-column="candidate"]')!;
    expect(empty.querySelector('.compare-empty')?.textContent).toBe('No matching requests');
    expect(empty.querySelector('button')).toBeNull();
  });

  it('lists preflight requests until the person hides them', () => {
    search('projects');
    expect(listed()).toEqual([1, 0, 2]);
    click('button[aria-pressed][class="np-chip"]:not([data-testid])');
    expect(listed()).toEqual([1, 0, 1]);
    expect(counts()[2]).toBe('1 of 2 requests');
  });

  it('keeps the query and filters when a replay is hidden and shown again', () => {
    search('projects');
    click('[data-testid="network-status-2xx"]');
    render(columns.slice(0, 2));
    render();
    expect(host.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe('projects');
    expect(host.querySelector('[data-testid="network-status-2xx"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(listed()).toEqual([1, 0, 2]);
  });

  it('reads out one total for the shared filters, not a count per replay', () => {
    search('projects');
    expect([...host.querySelectorAll('[role="status"], [aria-live]')].map((region) => region.textContent)).toEqual([
      '3 of 6 requests in 3 replays',
    ]);
  });

  it('reads out one total for Console too', () => {
    render(columns, 'console');
    search('failed');
    expect([...host.querySelectorAll('[role="status"], [aria-live]')].map((region) => region.textContent)).toEqual([
      '1 of 4 messages in 3 replays',
    ]);
  });

  it('counts requests on each recording clock while the faster run holds at a step', () => {
    const timed = [2000, 4000].map((at) => {
      const bundle = waterfallFixture();
      bundle.meta.id = `run-${at}`;
      bundle.steps = [
        { at: 0, kind: 'click' as const, label: 'Open' },
        { at, kind: 'click' as const, label: 'Apply' },
        { at: 6000, kind: 'click' as const, label: 'Pay' },
      ];
      bundle.network = [1000, 2500, 5000].map((time) => request({ id: String(time), at: time }));
      return { id: bundle.meta.id, bundle };
    });
    const tiles = compareTiles(timed).filter(isLoaded);
    const session = new CompareSession(tiles, 'run-4000');
    session.player.seek(3000);
    render(tiles.map((tile) => ({ ...tile, focused: tile.id === 'run-4000', player: session.playerFor(tile) })));
    expect([...host.querySelectorAll('.now-divider')].map((line) => line.getAttribute('data-reached'))).toEqual(['1', '2']);
  });
});
