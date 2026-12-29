// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { ComparePicker } from '@/compare/ComparePicker.tsx';
import { summarizeReplay } from '../src/shared/replay.ts';
import { replay } from './fixtures.ts';
import { setupMockApi } from './msw/server.ts';
import { settle } from './settle.ts';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { mock } = setupMockApi();

async function openPicker(exclude: string[], stageSize: number) {
  mock(
    http.get('*/api/replays', () => HttpResponse.json(['other'].map((id) => ({ ...summarizeReplay(replay(id)), title: `Replay ${id}` })))),
  );
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const picker = (
    <QueryClientProvider client={client}>
      <ComparePicker
        base={{ ...summarizeReplay(replay('main')), title: 'Replay main' }}
        exclude={exclude}
        stageSize={stageSize}
        open
        onOpenChange={vi.fn<(open: boolean) => void>()}
        onPick={vi.fn<(id: string) => void>()}
      />
    </QueryClientProvider>
  );
  await settle(() => root.render(picker));
  for (let turn = 0; turn < 4; turn++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  return () => {
    act(() => root.unmount());
    host.remove();
  };
}

describe('Compare with…', () => {
  it('says the stage is full when hidden recordings fill the other places', async () => {
    const close = await openPicker(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], 9);
    expect(document.body.querySelector('[role="status"]')?.textContent).toContain('Up to 9 recordings fit');
    expect(document.body.querySelector('.compare-picker-row')).toBeNull();
    close();
  });
});
