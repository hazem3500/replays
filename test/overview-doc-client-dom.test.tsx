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
import { networkViewer, waterfallFixture } from './waterfall-fixture.ts';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const reply = (spec: unknown, ok = true) => new Response(JSON.stringify({ spec }), { status: ok ? 200 : 500 });
const doc = (revision: number, layout: 'review' | 'story' = 'review'): OverviewLayoutSpec => ({
  version: 2,
  layout,
  revision,
  slots: { verdict: { id: 'verdict', result: 'fail', title: 'Broke' }, timeline: { id: 'timeline', moments: [] } },
});

function Probe({ onDoc }: { onDoc: (value: OverviewDoc) => void }) {
  const value = useOverviewDoc('r');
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

describe('the overview in the viewer', () => {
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

  describe('the overview document hook', () => {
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
      mount(<Probe onDoc={(value) => void (seen.current = value)} />);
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

  describe('the Overview tab when the document cannot be read', () => {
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
    it('rolls back and says so when the write is refused', async () => {
      const bundle = waterfallFixture();
      mount(
        <OverviewForRecording
          bundle={bundle}
          rows={[]}
          focused
          doc={idle(() => Promise.resolve({ ok: false as const, message: 'Nope' }))}
        />,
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
});
