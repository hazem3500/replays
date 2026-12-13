// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PlayerContext, ReplayController } from '@/player.ts';
import { ViewerContext, type ViewerActions } from '@/viewer/context.ts';
import type { NetworkRow } from '@/viewer/network/model.ts';
import { NetworkPanel } from '@/viewer/network/NetworkPanel.tsx';
import { waterfallFixture } from './waterfall-fixture.ts';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

function failedRow(id: string, at: number): NetworkRow {
  return {
    id,
    entry: {
      id,
      at,
      duration: 10,
      method: 'GET',
      url: `https://x.test/${id}`,
      status: 500,
      statusText: 'Server Error',
      requestHeaders: [],
      responseHeaders: [],
    },
    at,
    end: at + 10,
    measured: 10,
    type: 'fetch',
    failed: true,
    pending: false,
    slow: false,
    name: { host: 'x.test', path: `/${id}`, query: '' },
  };
}

let host: HTMLDivElement;
let root: Root;

function mount(selected: string | undefined, onSelect: (id?: string) => void) {
  act(() => {
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PlayerContext value={new ReplayController(waterfallFixture())}>
          <ViewerContext value={{ steps: [], errors: [], captions: false, captionNumbers: false } as unknown as ViewerActions}>
            <NetworkPanel
              rows={[failedRow('a', 0), failedRow('b', 100)]}
              steps={[]}
              duration={1000}
              human={false}
              selected={selected}
              onSelect={onSelect}
            />
          </ViewerContext>
        </PlayerContext>
      </QueryClientProvider>,
    );
  });
}

describe('opening the Network tab', () => {
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
  });

  it('selects nothing on its own when the recording has failed requests', async () => {
    const onSelect = vi.fn();
    mount(undefined, onSelect);
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(onSelect).not.toHaveBeenCalled();
    expect(host.querySelector('.np[data-open]')).toBeNull();
  });

  it('opens the request that is selected, such as one reached by a deep link', () => {
    mount('b', vi.fn());
    expect(host.querySelector('.np[data-open]')).not.toBeNull();
  });

  it('selects a request when its row is clicked', () => {
    const onSelect = vi.fn();
    mount(undefined, onSelect);
    const row = host.querySelector<HTMLElement>('[data-request-id="a"] button, button#request-switch-a');
    act(() => row?.click());
    expect(onSelect).toHaveBeenCalledWith('a');
  });
});
