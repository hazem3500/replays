// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CompareSession } from '@/compare/session.ts';
import { compareTiles, isLoaded } from '@/compare/tiles.ts';
import { PlayerContext } from '@/player.ts';
import { ViewerContext } from '@/viewer/context.ts';
import { buildNetworkRows } from '@/viewer/network/model.ts';
import { OverviewTab } from '@/viewer/overview/glance/OverviewTab.tsx';
import type { OverviewSpec } from '../src/shared/overview.ts';
import { networkViewer, request, waterfallFixture } from './waterfall-fixture.ts';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const guide = (at: number, extra: Array<{ title: string; at: number }> = []): OverviewSpec => ({
  version: 1,
  blocks: [
    {
      type: 'verdict',
      result: at === 2000 ? 'fail' : 'pass',
      title: at === 2000 ? 'Apply is broken' : 'Apply works',
    },
    { type: 'guide', steps: [{ title: 'Apply request', tab: 'network', at }, ...extra] },
    { type: 'stat', label: 'Requests', count: 'network:*' },
  ],
});

function run(at: number, spec: OverviewSpec | undefined, cut = false) {
  const bundle = waterfallFixture();
  bundle.meta.id = `run-${at}`;
  bundle.meta.title = `Checkout · ${at === 2000 ? 'main' : 'pr'}`;
  bundle.steps = [
    { at: 0, kind: 'click', label: 'Open' },
    { at, kind: 'click', label: 'Apply' },
  ];
  if (cut) bundle.steps.length = 1;
  bundle.network = [1000, at + 100].map((time) => request({ id: String(time), at: time }));
  return { id: bundle.meta.id, bundle, overview: spec };
}

let host: HTMLDivElement;
let root: Root;
const setTab = vi.fn<(tab: string) => void>();

function mount(specs: Array<OverviewSpec | undefined>, focus = 'run-4000', cut?: number) {
  const runs = [run(2000, specs[0], cut === 0), run(4000, specs[1], cut === 1)];
  const tiles = compareTiles(runs).filter(isLoaded);
  const session = new CompareSession(tiles, focus);
  const sides = tiles.map((tile, index) => ({
    ...tile,
    focused: tile.id === focus,
    player: session.playerFor(tile),
    overview: runs[index]?.overview,
  }));
  const focused = sides.find((side) => side.focused) ?? sides[0];
  if (!focused) throw new Error('no recording loaded');
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <PlayerContext value={session.player}>
          <ViewerContext value={{ ...networkViewer, setTab }}>
            <OverviewTab bundle={focused.bundle} rows={buildNetworkRows(focused.bundle)} spec={focused.overview} sides={sides} />
          </ViewerContext>
        </PlayerContext>
      </QueryClientProvider>,
    ),
  );
  return { session, sides };
}

const all = (testId: string) => [...host.querySelectorAll(`[data-testid="${testId}"]`)];
const stepRows = () => [...host.querySelectorAll('[data-testid="glance-steps"] li')];
const liveCounts = () => [...host.querySelectorAll('.gl-now')].map((node) => node.firstChild?.textContent);

const requestsSoFar = (side: ReturnType<typeof mount>['sides'][number]) =>
  String(side.bundle.network.filter((entry) => entry.at <= side.player.getTime()).length);

describe('the overview of compared recordings', () => {
  beforeEach(() => {
    setTab.mockClear();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('is one page with one answer, and keeps the other recording’s failure beside it', () => {
    mount([guide(2000), guide(4000)]);
    expect(all('overview-panel')).toHaveLength(1);
    expect(all('overview-verdict').map((node) => node.querySelector('h2')?.textContent)).toEqual(['Apply works']);
    expect(all('glance-other-result').map((node) => node.textContent)).toEqual(['MainFail']);
  });

  it('lists a step both recordings wrote once, with each recording’s own time', () => {
    mount([guide(2000), guide(4000)]);
    expect(stepRows()).toHaveLength(1);
    expect([...(stepRows()[0]?.querySelectorAll('.gl-times time') ?? [])].map((node) => node.textContent)).toEqual(['0:02.0', '0:04.0']);
  });

  it('says which recording a one-sided step belongs to', () => {
    mount([guide(2000, [{ title: 'Warning', at: 2500 }]), guide(4000)]);
    expect(stepRows().map((row) => row.querySelector('.gl-only')?.textContent ?? '')).toEqual(['', 'Only in Main']);
  });

  it('counts each recording’s number on its own clock as the shared playhead moves', () => {
    const { session, sides } = mount([guide(2000), guide(4000)]);
    expect(liveCounts()).toEqual(['0', '0']);
    act(() => session.player.seek(2500));
    const own = sides.map(requestsSoFar);
    expect(liveCounts()).toEqual(own);
    act(() => session.player.seek(session.player.duration));
    expect(liveCounts()).toEqual(['2', '2']);
  });

  it('moves the recordings to a picked step and opens its tab', () => {
    const { session, sides } = mount([guide(2000), guide(4000)]);
    act(() => {
      stepRows()[0]
        ?.querySelector('button')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(sides.find((side) => side.focused)?.player.getTime()).toBe(4000);
    expect(session.player.getTime()).toBeGreaterThan(0);
    expect(setTab).toHaveBeenCalledWith('network');
  });

  it('still merges into one page when only one recording has a spec', () => {
    mount([undefined, guide(4000)]);
    expect(all('overview-verdict')).toHaveLength(1);
    expect(host.querySelector('[data-testid="glance-steps"] .gl-head')?.textContent).toContain('from Pr');
    expect(all('glance-number').length).toBeGreaterThan(0);
  });
});

const reads = (at: number): OverviewSpec => ({
  version: 1,
  blocks: [
    { type: 'verdict', result: 'pass', title: 'Fewer requests' },
    { type: 'stat', label: 'Requests after 3 s', count: 'network:*', from: 3000, headline: true, better: 'lower' },
    { type: 'guide', steps: [{ title: 'Apply request', tab: 'network', at }] },
  ],
});
const counts = () => all('glance-hero-count').map((node) => node.firstChild?.textContent);
const result = () => all('glance-hero-result').map((node) => node.textContent);

describe('the number a comparison is about', () => {
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('says the result is still to come before either recording has reached its requests', () => {
    mount([undefined, reads(4000)]);
    expect([counts(), result()]).toEqual([['0', '0'], ['Result still to come']]);
  });

  it('counts what each recording really has and then says the difference in words', () => {
    const { session } = mount([undefined, reads(4000)]);
    act(() => session.player.seek(session.player.duration));
    expect([counts(), result()]).toEqual([['0', '1'], ['1 more than Main']]);
  });

  it.each([
    [0, 'Main'],
    [1, 'Pr'],
  ])('states no difference when recording %i never reached the counted step', (cut, name) => {
    const fromStep: OverviewSpec = {
      version: 1,
      blocks: [{ type: 'stat', label: 'Requests after Apply', count: 'network:*', fromStep: 1, headline: true, better: 'lower' }],
    };
    const { session } = mount([undefined, fromStep], 'run-4000', cut);
    act(() => session.player.seek(session.player.duration));
    const heading = host.querySelector('[data-testid="glance-hero-result"]');
    expect([heading?.textContent, heading?.getAttribute('data-change')]).toEqual([`No difference to show: not recorded in ${name}`, null]);
  });

  it('moves playback to a mark that is picked', () => {
    const { sides } = mount([undefined, reads(4000)]);
    act(() => {
      all('glance-hero-burst')[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(sides.find((side) => side.focused)?.player.getTime()).toBe(4100);
  });
});
