// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PlayerContext } from '@/player.ts';
import { AppPanel, PanelForRecording } from '@/viewer/panels/AppPanel.tsx';
import { currentEventIndex, panelTabs } from '@/viewer/panels/model.ts';
import { inspectorTabItems } from '@/viewer/inspector-tabs.ts';
import type { ReplayPanel } from '../src/shared/replay.ts';
import { replay } from './fixtures.ts';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const panel: ReplayPanel = {
  id: 'local-store',
  title: 'Local store',
  observedFrom: 1000,
  chips: [{ label: 'sync', state: 'enabled' }],
  summary: {
    columns: ['collection', 'rows', 'state'],
    rows: [
      ['tasks', 412, 'ready'],
      ['tags', 0, null],
    ],
  },
  events: [
    { at: 1000, label: 'tasks loading' },
    { at: 1180, label: 'tasks ready', kind: 'collection', data: { rows: 412, elapsedMs: 180 } },
  ],
};

let time = 0;
const listeners = new Set<() => void>();
const seek = vi.fn<(to: number) => void>((to) => {
  time = to;
  for (const listener of listeners) listener();
});
const player = {
  getTime: () => time,
  seek,
  subscribeTime: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

let host: HTMLDivElement;
let root: Root;
const render = (node: React.ReactNode) =>
  act(() =>
    root.render(
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- why: the panel reads only getTime, seek and subscribeTime.
      <PlayerContext value={player as never}>{node}</PlayerContext>,
    ),
  );
const setTime = (to: number) => act(() => seek(to));
const q = (selector: string) => host.querySelector(selector);

describe('AppPanel', () => {
  beforeEach(() => {
    time = 0;
    seek.mockClear();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('highlights the latest event at the playhead and seeks on click', () => {
    render(<AppPanel panel={panel} />);
    setTime(1100);
    const events = [...host.querySelectorAll('.ap-event')];
    expect(events.map((item) => item.hasAttribute('data-current'))).toEqual([true, false]);
    act(() => events[1]?.querySelector<HTMLElement>('button')?.click());
    expect(seek).toHaveBeenLastCalledWith(1180);
    expect(host.querySelectorAll('.ap-event')[1]?.hasAttribute('data-current')).toBe(true);
  });

  it('says not observed before the first report, in the summary and the event list', () => {
    render(<AppPanel panel={panel} />);
    setTime(500);
    expect(q('[data-testid="panel-not-observed-here"]')?.textContent).toContain('Not observed at this point');
    expect(q('.ap-table')).toBeNull();
    expect(q('.ap-chips')).toBeNull();
    expect(q('[data-testid="panel-not-observed-yet"]')?.textContent).toContain('Not observed yet');
    setTime(1000);
    expect(q('[data-testid="panel-not-observed-here"]')).toBeNull();
    expect(q('.ap-table')).not.toBeNull();
  });

  it('shows a null cell as not captured, apart from zero', () => {
    render(<AppPanel panel={panel} />);
    setTime(2000);
    const cells = [...(host.querySelectorAll('tbody tr')[1]?.querySelectorAll('td') ?? [])].map((cell) => cell.textContent);
    expect(cells).toEqual(['tags', '0', 'not captured']);
    expect(host.querySelectorAll('[data-testid="panel-cell-not-captured"]')).toHaveLength(1);
  });

  it('shows "Not captured in this replay" for a recording without the panel', () => {
    render(<PanelForRecording panel={undefined} title="Local store" />);
    expect(q('[data-testid="panel-not-captured"]')?.textContent).toContain('Not captured in this replay');
  });
});

describe('panel model', () => {
  it('finds the latest event at or before the time, in any order', () => {
    const events = [
      { at: 50, label: 'b' },
      { at: 10, label: 'a' },
    ];
    expect(currentEventIndex(events, 5)).toBe(-1);
    expect(currentEventIndex(events, 20)).toBe(1);
    expect(currentEventIndex(events, 60)).toBe(0);
  });

  it('lists a panel once when either recording has it, and adds one tab per panel', () => {
    const a = { ...replay(), panels: { version: 1 as const, items: [panel] } };
    const b = replay();
    expect(panelTabs([b, a])).toEqual([{ id: 'local-store', title: 'Local store' }]);
    const items = inspectorTabItems({ stepCount: 0, rail: true, badges: {}, panels: panelTabs([a, b]) });
    expect(items.find((item) => item.id === 'panel:local-store')).toMatchObject({ label: 'Local store', group: 'more' });
  });
});
