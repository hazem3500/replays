// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useOverviewDoc, type OverviewDoc } from '@/hooks/use-overview-doc.ts';
import { PlayerContext, ReplayController } from '@/player.ts';
import { ViewerContext } from '@/viewer/context.ts';
import { OverviewForRecording } from '@/viewer/overview/OverviewPanel.tsx';
import type { OverviewLayoutSpec } from '../src/shared/overview.ts';
import { buildNetworkRows } from '@/viewer/network/model.ts';
import { networkViewer, request, waterfallFixture } from './waterfall-fixture.ts';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const reply = (spec: unknown, ok = true) => new Response(JSON.stringify({ spec }), { status: ok ? 200 : 500 });
const doc = (revision: number, layout: 'review' | 'story' = 'review'): OverviewLayoutSpec => ({
  version: 2,
  layout,
  revision,
  slots: { verdict: { id: 'verdict', result: 'fail', title: 'Broke' }, timeline: { id: 'timeline', moments: [] } },
});

function Probe({ onDoc, id }: { onDoc: (value: OverviewDoc) => void; id: string | undefined }) {
  const value = useOverviewDoc(id);
  useEffect(() => {
    onDoc(value);
  });
  return null;
}

let host: HTMLDivElement;
let root: Root;

const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

function mount(node: React.ReactNode) {
  act(() => {
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PlayerContext value={new ReplayController(waterfallFixture())}>
          <ViewerContext value={{ ...networkViewer, notify }}>{node}</ViewerContext>
        </PlayerContext>
      </QueryClientProvider>,
    );
  });
}
const notify = vi.fn<(message: string) => void>();

const idle = (layout: OverviewDoc['layout']): OverviewDoc => ({
  spec: doc(1),
  loading: false,
  failed: false,
  patch: () => Promise.resolve({ ok: true as const }),
  layout,
  note: () => Promise.resolve({ ok: true as const }),
});
const layoutOf = () => host.querySelector('[data-testid="overview-panel"]')?.getAttribute('data-layout');
const click = (name: string) =>
  act(async () => {
    [...host.querySelectorAll('.lo-switch button')]
      .find((b) => b.textContent === name)
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await Promise.resolve();
  });

function useHost() {
  beforeEach(() => {
    notify.mockClear();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
}

describe('the overview document hook', () => {
  useHost();
  it('ignores an older poll that resolves after a newer write', async () => {
    const releases: Array<(value: Response) => void> = [];
    const poll = new Promise<Response>((resolve) => {
      releases.push(resolve);
    });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(() => Promise.resolve(reply(doc(1))))
      .mockImplementationOnce(() => poll)
      .mockImplementation(() => Promise.resolve(reply(doc(3, 'story'))));
    vi.stubGlobal('fetch', fetchMock);
    const seen: { current?: OverviewDoc } = {};
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    mount(<Probe id="r" onDoc={(value) => void (seen.current = value)} />);
    await flush();
    expect(seen.current?.spec?.revision).toBe(1);
    act(() => void vi.advanceTimersByTime(4000));
    await act(async () => void (await seen.current?.layout('story', doc(1))));
    expect(seen.current?.spec?.revision).toBe(3);
    await act(async () => {
      releases[0]?.(reply(doc(2)));
      await poll;
    });
    expect(seen.current?.spec?.revision).toBe(3);
    vi.useRealTimers();
  });
});

const byUrl = (docs: Record<string, unknown>, writes: Array<{ url: string; body: string }> = []) =>
  vi.fn<typeof fetch>((input, init) => {
    const url = String(input);
    if (init?.method === 'PUT') writes.push({ url, body: String(init.body) });
    const key = Object.keys(docs).find((id) => url.includes(`/replays/${id}/`));
    return Promise.resolve(reply(key ? docs[key] : null));
  });
const track = () => {
  const seen: { current?: OverviewDoc } = {};
  const render = (id: string | undefined) => mount(<Probe id={id} onDoc={(value) => void (seen.current = value)} />);
  return { seen, render };
};

describe('the overview document hook across recordings', () => {
  useHost();
  it("drops the previous recording's document when focus moves to a lower revision or to none", async () => {
    vi.stubGlobal('fetch', byUrl({ a: doc(5, 'story'), b: doc(2) }));
    const { seen, render } = track();
    render('a');
    await flush();
    expect(seen.current?.spec?.revision).toBe(5);
    render('b');
    expect(seen.current?.spec).toBeUndefined();
    await flush();
    expect(seen.current?.spec?.revision).toBe(2);
    render(undefined);
    expect(seen.current?.spec).toBeUndefined();
    expect(seen.current?.loading).toBe(false);
  });

  it('shows no document for a recording that has none instead of the previous one', async () => {
    vi.stubGlobal('fetch', byUrl({ a: doc(5, 'story') }));
    const { seen, render } = track();
    render('a');
    await flush();
    render('c');
    await flush();
    expect(seen.current?.spec).toBeNull();
  });

  it("writes the new recording's own document, never the previous one's", async () => {
    const writes: Array<{ url: string; body: string }> = [];
    vi.stubGlobal('fetch', byUrl({ a: doc(5, 'story'), b: doc(2) }, writes));
    const { seen, render } = track();
    render('a');
    await flush();
    render('b');
    await flush();
    await act(async () => void (await seen.current?.layout('story', doc(2))));
    expect(writes).toHaveLength(1);
    expect(writes[0]?.url).toContain('/replays/b/');
    expect(JSON.parse(writes[0]?.body ?? '{}')).toMatchObject({ revision: 2 });
  });

  it('ignores a write reply that lands after focus moved', async () => {
    const release: { current: (value: Response) => void } = { current: () => undefined };
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      if (init?.method === 'PUT') return new Promise<Response>((resolve) => void (release.current = resolve));
      return Promise.resolve(reply(url.includes('/replays/a/') ? doc(1) : doc(2)));
    });
    vi.stubGlobal('fetch', fetchMock);
    const { seen, render } = track();
    render('a');
    await flush();
    const pending = seen.current?.layout('story', doc(1));
    render('b');
    await flush();
    expect(seen.current?.spec?.revision).toBe(2);
    await act(async () => {
      release.current(reply(doc(9, 'story')));
      await pending;
    });
    expect(seen.current?.spec?.revision).toBe(2);
  });
});

describe('the Overview tab when the document cannot be read', () => {
  useHost();
  it('shows the defaults and the context strip instead of a skeleton', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline'))),
    );
    const bundle = waterfallFixture();
    function Panel() {
      const overview = useOverviewDoc('r');
      return <OverviewForRecording bundle={bundle} rows={[]} focused doc={overview} />;
    }
    mount(<Panel />);
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
    await flush();
    expect(host.querySelector('[aria-busy="true"]')).toBeNull();
    expect(host.querySelector('[data-testid="overview-panel"]')).not.toBeNull();
    expect(host.querySelector('.ov-ctx, [data-testid="overview-context-fact"]')).not.toBeNull();
  });
});

describe('choosing a layout', () => {
  useHost();
  it('rolls back and says so when the write is refused', async () => {
    const bundle = waterfallFixture();
    mount(
      <OverviewForRecording bundle={bundle} rows={[]} focused doc={idle(() => Promise.resolve({ ok: false as const, message: 'Nope' }))} />,
    );
    expect(layoutOf()).toBe('review');
    await click('Story');
    await flush();
    expect(layoutOf()).toBe('review');
    expect(notify).toHaveBeenCalledWith('Nope');
  });

  it('follows a later stored layout over an earlier pick', async () => {
    const bundle = waterfallFixture();
    const keep = idle(() => Promise.resolve({ ok: true as const }));
    mount(<OverviewForRecording bundle={bundle} rows={[]} focused doc={keep} />);
    await click('Story');
    expect(layoutOf()).toBe('story');
    mount(<OverviewForRecording bundle={bundle} rows={[]} focused doc={{ ...keep, spec: doc(2, 'review') }} />);
    expect(layoutOf()).toBe('review');
  });
});

const failingBundle = () => {
  const bundle = waterfallFixture();
  bundle.network = [
    request({ id: 'ok', at: 1200 }),
    request({ id: 'bad', at: 2500, url: 'https://example.com/api/coupons/SPRING10', status: 404, statusText: 'Not Found' }),
    request({ id: 'worse', at: 4000, url: 'https://example.com/api/pay', status: 500, statusText: 'Server Error' }),
  ];
  return bundle;
};
const show = (bundle: ReturnType<typeof waterfallFixture>, viewer = networkViewer) => {
  const spec: OverviewLayoutSpec = { version: 2, layout: 'review', slots: {} };
  act(() => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <PlayerContext value={new ReplayController(bundle)}>
          <ViewerContext value={viewer}>
            <OverviewForRecording
              bundle={bundle}
              rows={buildNetworkRows(bundle)}
              focused
              doc={{ ...idle(() => Promise.resolve({ ok: true as const })), spec }}
            />
          </ViewerContext>
        </PlayerContext>
      </QueryClientProvider>,
    );
  });
};
const press = (element: Element | null | undefined) => act(() => void element?.dispatchEvent(new MouseEvent('click', { bubbles: true })));

describe('the verdict card', () => {
  useHost();
  it('links the first failure to its Network row', () => {
    const setTab = vi.fn<(tab: string) => void>();
    const setExpandedRequest = vi.fn<(id: string | undefined) => void>();
    const bundle = failingBundle();
    show(bundle, { ...networkViewer, setTab, setExpandedRequest });
    const link = host.querySelector('.lo-first button');
    expect(link?.textContent).toContain('GET /api/coupons/SPRING10');
    press(link);
    expect(setTab).toHaveBeenCalledWith('network');
    expect(setExpandedRequest).toHaveBeenCalledWith(buildNetworkRows(bundle)[1]?.id);
  });

  it('shows no first failure link when nothing failed', () => {
    show(waterfallFixture());
    expect(host.querySelector('.lo-top')).not.toBeNull();
    expect(host.querySelector('.lo-first')).toBeNull();
  });

  it('counts only what failed, and every one of those from the start, before the first failure', () => {
    show(failingBundle());
    const stats = host.querySelectorAll('.lo-top .lo-stats li');
    expect([...stats].map((stat) => stat.textContent)).toEqual(['2Failed requests']);
  });

  it('shows no counters for a recording where nothing failed', () => {
    show(waterfallFixture());
    expect(host.querySelector('.lo-top .lo-stats')).toBeNull();
  });

  it('previews three moments until See all is pressed', () => {
    const bundle = failingBundle();
    bundle.steps = [1000, 2000, 3000, 5000, 6000].map((at) => ({ at, kind: 'click' as const, label: `Step at ${at}`, selector: '#a' }));
    show(bundle);
    const list = host.querySelector('.lo-timeline ol, .lo-timeline ul');
    const before = list?.children.length;
    const more = [...host.querySelectorAll('button.lo-more')].find((button) => button.getAttribute('aria-controls') === list?.id);
    expect(before).toBe(3);
    press(more);
    expect(host.querySelector(`#${CSS.escape(list?.id ?? '')}`)?.children.length).toBeGreaterThan(3);
  });
});
