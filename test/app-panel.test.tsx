// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import { PlayerContext, ReplayController } from '@/player.ts';
import { AppPanel, PanelForRecording } from '@/viewer/panels/AppPanel.tsx';
import { currentEventIndex, panelStateIndex, panelTabs, reachablePanelStates } from '@/viewer/panels/model.ts';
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

let player: ReplayController;
let seek: MockInstance<ReplayController['seek']>;

let host: HTMLDivElement;
let root: Root;
const render = (node: React.ReactNode) => act(() => root.render(<PlayerContext value={player}>{node}</PlayerContext>));
const setTime = (to: number) => act(() => player.seek(to));
const q = (selector: string) => host.querySelector(selector);
const shown = () => [...host.querySelectorAll('tbody td')].map((item) => item.textContent);
const tree = (name: string) => ({ columns: ['element'], rows: [[name]] });

describe('AppPanel', () => {
  beforeEach(() => {
    player = new ReplayController({
      ...replay(),
      events: [
        { type: 4, timestamp: 0 },
        { type: 2, timestamp: 3000 },
      ],
    });
    seek = vi.spyOn(player, 'seek');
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

  it('shows the snapshot at the playhead and says which moment it is from', () => {
    render(
      <AppPanel
        panel={{
          ...panel,
          snapshots: [
            { at: 1500, summary: tree('Start') },
            { at: 2500, summary: tree('Stop') },
          ],
        }}
      />,
    );
    setTime(1200);
    expect(shown()).toEqual(['tasks', '412', 'ready', 'tags', '0', 'not captured']);
    expect(q('[data-testid="panel-state-at"]')?.textContent).toBe('Showing the state at 0:01.0, 1 of 3.');
    setTime(1500);
    expect(shown()).toEqual(['Start']);
    expect(q('.ap-chips')).toBeNull();
    expect(q('[data-testid="panel-state-at"]')?.textContent).toBe('Showing the state at 0:01.5, 2 of 3.');
    setTime(2900);
    expect(shown()).toEqual(['Stop']);
    setTime(1600);
    expect(shown()).toEqual(['Start']);
  });

  it('says nothing was reported yet before the first snapshot of a panel with no state of its own', () => {
    render(
      <AppPanel
        panel={{ id: 'tree', title: 'Tree', observedFrom: 0, snapshots: [{ at: 1500, chips: [{ label: 'ready', state: 'ok' }] }] }}
      />,
    );
    setTime(500);
    expect(q('.ap')?.textContent).toContain('No state was reported by this point.');
    expect(q('[data-testid="panel-state-at"]')).toBeNull();
    setTime(1500);
    expect(q('.ap-chips')?.textContent).toContain('ready');
    expect(q('[data-testid="panel-state-at"]')?.textContent).toBe('Showing the state at 0:01.5, 1 of 1.');
  });

  it('counts only the states some moment shows, and says when a snapshot is empty', () => {
    const snapshots = [
      { at: 1000, summary: tree('A') },
      { at: 2000, summary: tree('B') },
      { at: 2000, summary: tree('C') },
      { at: 2500 },
      { at: 5000, summary: tree('After the end') },
    ];
    render(<AppPanel panel={{ ...panel, snapshots }} />);
    setTime(2100);
    expect(shown()).toEqual(['C']);
    expect(q('[data-testid="panel-state-at"]')?.textContent).toBe('Showing the state at 0:02.0, 2 of 3.');
    setTime(2600);
    expect(q('.ap-table')).toBeNull();
    expect(q('.ap')?.textContent).toContain('The app reported an empty state here.');
    expect(q('[data-testid="panel-state-at"]')?.textContent).toBe('Showing the state at 0:02.5, 3 of 3.');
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

  it('picks the latest snapshot at or before the time, the panel state before the first, nothing before observedFrom', () => {
    const timed = { observedFrom: 100, snapshots: [{ at: 200 }, { at: 300 }, { at: 300 }] };
    expect(panelStateIndex(timed, 99)).toBeUndefined();
    expect(panelStateIndex(timed, 100)).toBe(-1);
    expect(panelStateIndex(timed, 250)).toBe(0);
    expect(panelStateIndex(timed, 300)).toBe(2);
    expect(panelStateIndex({ observedFrom: 0 }, 50)).toBe(-1);
  });

  it('lists the reachable states: the panel own state only before a later first snapshot, the last of each time', () => {
    const summary = { columns: ['a'], rows: [] };
    expect(reachablePanelStates({ observedFrom: 0, summary, snapshots: [{ at: 5 }, { at: 9 }, { at: 9 }] })).toEqual([-1, 0, 2]);
    expect(reachablePanelStates({ observedFrom: 5, summary, snapshots: [{ at: 5 }, { at: 9 }] })).toEqual([0, 1]);
    expect(reachablePanelStates({ observedFrom: 0, snapshots: [{ at: 5 }] })).toEqual([0]);
    expect(reachablePanelStates({ observedFrom: 0, chips: [], snapshots: [{ at: 5 }] })).toEqual([0]);
    expect(reachablePanelStates({ observedFrom: 0, summary, snapshots: [{ at: 5 }, { at: 9 }] }, 8)).toEqual([-1, 0]);
  });

  it('lists a panel once when either recording has it, and adds one tab per panel', () => {
    const a = { ...replay(), panels: { version: 1 as const, items: [panel] } };
    const b = replay();
    expect(panelTabs([b, a])).toEqual([{ id: 'local-store', title: 'Local store' }]);
    const items = inspectorTabItems({ stepCount: 0, rail: true, overview: false, badges: {}, panels: panelTabs([a, b]) });
    expect(items.find((item) => item.id === 'panel:local-store')).toMatchObject({ label: 'Local store', group: 'more' });
  });
});
