// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PlayerContext, ReplayController } from '@/player.ts';
import { ViewerContext, type ViewerActions } from '@/viewer/context.ts';
import type { NetworkRow } from '@/viewer/network/model.ts';
import { NetworkPanel } from '@/viewer/network/NetworkPanel.tsx';
import { SharedFilterScope } from '@/viewer/SplitPanels.tsx';
import { waterfallFixture } from './waterfall-fixture.ts';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

function row(id: string, at: number, failed: boolean): NetworkRow {
  return {
    id,
    entry: {
      id,
      at,
      duration: 10,
      method: 'GET',
      url: `https://x.test/${id}`,
      status: failed ? 500 : 200,
      statusText: '',
      requestHeaders: [],
      responseHeaders: [],
    },
    at,
    end: at + 10,
    measured: 10,
    type: 'fetch',
    failed,
    pending: false,
    slow: false,
    name: { host: 'x.test', path: `/${id}`, query: '' },
  };
}

const BASELINE = [row('a', 0, false), row('b', 100, true), row('c', 200, false), row('d', 300, false)];
const CANDIDATE = [row('e', 0, true), row('f', 100, true), row('g', 200, false)];

let host: HTMLDivElement;
let root: Root;

function Column({ name, rows }: { name: string; rows: NetworkRow[] }) {
  return (
    <section data-testid={`column-${name}`}>
      <NetworkPanel rows={rows} steps={[]} duration={1000} human={false} selected={undefined} onSelect={() => {}} />
    </section>
  );
}

const column = (name: string) => host.querySelector<HTMLElement>(`[data-testid="column-${name}"]`);
const chips = (name: string) =>
  [...(column(name)?.querySelectorAll('.np-chip[data-testid^="network-status-"]') ?? [])].map((chip) => chip.textContent);
const listed = (name: string) => column(name)?.querySelectorAll('[data-request-id]').length;

describe('the Network header of compared recordings', () => {
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <PlayerContext value={new ReplayController(waterfallFixture())}>
            <ViewerContext value={{ steps: [], errors: [], captions: false, captionNumbers: false } as unknown as ViewerActions}>
              <SharedFilterScope active>
                <Column name="baseline" rows={BASELINE} />
                <Column name="candidate" rows={CANDIDATE} />
              </SharedFilterScope>
            </ViewerContext>
          </PlayerContext>
        </QueryClientProvider>,
      ),
    );
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('gives every column the same filter chips, each counting its own recording', () => {
    expect(chips('baseline')).toEqual(['All4', 'Failed1']);
    expect(chips('candidate')).toEqual(['All3', 'Failed2']);
    for (const name of ['baseline', 'candidate']) {
      expect(column(name)?.querySelector('[data-testid="network-toolbar"]')).not.toBeNull();
      expect(column(name)?.querySelector('[data-testid="network-timeline-toggle"]')).not.toBeNull();
      expect(column(name)?.querySelector('[data-testid="network-search-toggle"]')).not.toBeNull();
    }
  });

  it('filters both tables from a chip in either column', () => {
    act(() => column('candidate')?.querySelector<HTMLElement>('[data-testid="network-status-failed"]')?.click());
    expect([listed('baseline'), listed('candidate')]).toEqual([1, 2]);
    act(() => column('baseline')?.querySelector<HTMLElement>('[data-testid="network-status-failed"]')?.click());
    expect([listed('baseline'), listed('candidate')]).toEqual([4, 3]);
  });
});
