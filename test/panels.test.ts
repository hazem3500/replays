import { describe, expect, it } from 'vitest';

import { createPanelsBuffer, finishPanels, mergePanelsChunk, PANEL_CAPS, type PanelsChunk } from '../src/recorder/panels-buffer.ts';
import { redactPanels, SECRET_KEY as RECORDER_SECRET_KEY } from '../src/recorder/panels-redact.ts';
import {
  assertReplayPanels,
  PANEL_LIMITS,
  redactReplayPanels,
  SECRET_KEY,
  shiftReplayPanels,
  type ReplayPanels,
} from '../src/shared/panels.ts';
import { assertReplayBundle } from '../src/shared/replay.ts';
import { replay } from './fixtures.ts';

const panels = (): ReplayPanels => ({
  version: 1,
  items: [
    {
      id: 'local-store',
      title: 'Local store',
      observedFrom: 100,
      summary: {
        columns: ['collection', 'rows', 'state'],
        rows: [
          ['tasks', 412, 'ready'],
          ['tags', 12, 'stale'],
        ],
        status: ['ok', 'warn'],
      },
      chips: [{ label: 'sync', state: 'enabled' }],
      events: [{ at: 180, label: 'tasks ready', level: 'info', kind: 'load', data: { rows: 412, ms: 180 } }],
    },
  ],
});

const mutate = (change: (value: any) => void) => {
  const value = structuredClone(panels());
  change(value);
  return value;
};

describe('assertReplayPanels', () => {
  it('accepts a full panel and a bundle that carries it', () => {
    expect(() => assertReplayPanels(panels())).not.toThrow();
    expect(() => assertReplayBundle({ ...replay(), panels: panels() })).not.toThrow();
  });

  it('accepts a bundle without panels', () => {
    expect(() => assertReplayBundle(replay())).not.toThrow();
  });

  it.each<[string, ReplayPanels]>([
    ['an unknown key', mutate((v) => (v.extra = 1))],
    ['an unknown panel key', mutate((v) => (v.items[0].extra = 1))],
    ['version 2', mutate((v) => (v.version = 2))],
    ['a bad id', mutate((v) => (v.items[0].id = 'Local Store'))],
    ['a long title', mutate((v) => (v.items[0].title = 'x'.repeat(PANEL_LIMITS.titleLength + 1)))],
    ['duplicate ids', mutate((v) => v.items.push({ ...v.items[0] }))],
    ['nine panels', mutate((v) => (v.items = Array.from({ length: 9 }, (_unused, i) => ({ id: `p${i}`, title: 'p', observedFrom: 0 }))))],
    ['seven columns', mutate((v) => (v.items[0].summary = { columns: Array.from({ length: 7 }, (_unused, i) => `c${i}`), rows: [] }))],
    ['a ragged row', mutate((v) => v.items[0].summary.rows.push(['only one']))],
    ['an object cell', mutate((v) => (v.items[0].summary.rows[0][0] = { a: 1 }))],
    ['201 rows', mutate((v) => (v.items[0].summary.rows = Array.from({ length: 201 }, () => ['a', 1, 'b'])))],
    ['a bad row status', mutate((v) => (v.items[0].summary.status = ['nope']))],
    ['a bad chip state', mutate((v) => (v.items[0].chips[0].state = 'maybe'))],
    ['a missing observedFrom', mutate((v) => delete v.items[0].observedFrom)],
    ['a negative observedFrom', mutate((v) => (v.items[0].observedFrom = -1))],
    ['a negative event time', mutate((v) => (v.items[0].events[0].at = -1))],
    ['a bad level', mutate((v) => (v.items[0].events[0].level = 'fatal'))],
    ['a long label', mutate((v) => (v.items[0].events[0].label = 'x'.repeat(PANEL_LIMITS.labelLength + 1)))],
    [
      '13 data keys',
      mutate((v) => (v.items[0].events[0].data = Object.fromEntries(Array.from({ length: 13 }, (_unused, i) => [`k${i}`, i])))),
    ],
    ['nested data', mutate((v) => (v.items[0].events[0].data = { a: { b: 1 } }))],
    ['2001 events', mutate((v) => (v.items[0].events = Array.from({ length: 2001 }, (_unused, i) => ({ at: i, label: 'e' }))))],
  ])('rejects %s', (_name, value) => {
    expect(() => assertReplayPanels(value)).toThrow(/\S/);
  });

  it('rejects non-plain JSON', () => {
    expect(() => assertReplayPanels(Object.assign(Object.create({ inherited: 1 }), panels()))).toThrow(/plain JSON|object/);
    expect(() => assertReplayPanels([])).toThrow(/plain JSON|object/);
    expect(() => assertReplayPanels(null)).toThrow(/plain JSON|object/);
  });

  it('rejects a track over 256 KiB', () => {
    const big = mutate((v) => {
      v.items = Array.from({ length: 4 }, (_, p) => ({
        id: `p${p}`,
        title: 'p',
        observedFrom: 0,
        events: Array.from({ length: 700 }, (_unused, i) => ({
          at: i,
          label: 'x'.repeat(PANEL_LIMITS.labelLength),
          data: { a: 'y'.repeat(PANEL_LIMITS.dataValueLength) },
        })),
      }));
    });
    expect(() => assertReplayPanels(big)).toThrow(/256|large|size/i);
  });
});

describe('redactReplayPanels', () => {
  it('masks emails, tokens and secret-named data in labels, cells and data', () => {
    const input: ReplayPanels = {
      version: 1,
      items: [
        {
          id: 'auth',
          title: 'Auth for ada@example.com',
          observedFrom: 0,
          summary: { columns: ['who'], rows: [['ada@example.com']] },
          chips: [{ label: 'ada@example.com', state: 'ok' }],
          events: [{ at: 0, label: 'login ada@example.com', data: { token: 'abc', apiKey: 'k', rows: 3, note: 'a'.repeat(40) } }],
        },
      ],
    };
    const out = JSON.stringify(redactReplayPanels(input));
    expect(out).not.toContain('ada@example.com');
    expect(out).not.toContain('"token"');
    expect(out).not.toContain('"apiKey"');
    expect(out).not.toContain('a'.repeat(40));
    expect(out).toContain('"rows":3');
    expect(() => assertReplayPanels(JSON.parse(out))).not.toThrow();
  });

  it('cuts query strings and fragments from URLs in labels, data and cells', () => {
    const input: ReplayPanels = {
      version: 1,
      items: [
        {
          id: 'net',
          title: 'Net',
          observedFrom: 0,
          summary: { columns: ['url'], rows: [['https://api.example.com/v1/tasks?since=2026&sig=abc#top'], ['/api/tags?workspace=9']] },
          events: [{ at: 0, label: 'GET https://api.example.com/v1/tasks?since=1 done', data: { path: '/api/tasks?page=2', rows: 3 } }],
        },
      ],
    };
    const out = redactReplayPanels(input).items[0];
    expect(out?.summary?.rows).toEqual([['https://api.example.com/v1/tasks'], ['/api/tags']]);
    expect(out?.events?.[0]?.label).toBe('GET https://api.example.com/v1/tasks done');
    expect(out?.events?.[0]?.data).toEqual({ path: '/api/tasks', rows: 3 });
  });

  it('drops an email-only data value, nulls an email-only cell, and keeps null as null', () => {
    const input: ReplayPanels = {
      version: 1,
      items: [
        {
          id: 'who',
          title: 'Who',
          observedFrom: 0,
          summary: { columns: ['a', 'b', 'c'], rows: [['ada@example.com', null, 0]] },
          events: [{ at: 0, label: 'x', data: { user: 'ada@example.com', rows: 1 } }],
        },
      ],
    };
    const out = redactReplayPanels(input).items[0];
    expect(out?.summary?.rows[0]).toEqual([null, null, 0]);
    expect(out?.events?.[0]?.data).toEqual({ rows: 1 });
    expect(() => assertReplayPanels(redactReplayPanels(input))).not.toThrow();
  });

  it('applies host rules and the sanitizer pass', () => {
    const out = redactReplayPanels(panels(), { text: [{ pattern: 'tasks', replace: 'items' }] } as never);
    expect(JSON.stringify(out)).not.toContain('tasks');
  });
});

describe('recorder redaction parity', () => {
  it('uses the same secret key rule and the same URL and email handling as the shared copy', () => {
    expect(RECORDER_SECRET_KEY.source).toBe(SECRET_KEY.source);
    const input: ReplayPanels = {
      version: 1,
      items: [
        {
          id: 'p',
          title: 'P',
          observedFrom: 0,
          summary: { columns: ['u'], rows: [['https://a.example.com/x?sig=1#h'], ['ada@example.com'], [null]] },
          events: [{ at: 0, label: 'GET /api/tasks?page=2', data: { who: 'ada@example.com', token: 't', rows: 2 } }],
        },
      ],
    };
    const recorder = redactPanels(input).items[0];
    const shared = redactReplayPanels(input).items[0];
    expect(recorder?.summary?.rows).toEqual(shared?.summary?.rows);
    expect(recorder?.events?.[0]?.label).toBe(shared?.events?.[0]?.label);
    expect(recorder?.events?.[0]?.data).toEqual(shared?.events?.[0]?.data);
    expect(recorder?.events?.[0]?.data).toEqual({ rows: 2 });
  });
});

describe('shiftReplayPanels', () => {
  it('moves every event time and never below zero', () => {
    expect(shiftReplayPanels(panels(), 500).items[0]?.events?.[0]?.at).toBe(0);
    expect(shiftReplayPanels(panels(), -20).items[0]?.events?.[0]?.at).toBe(200);
    expect(shiftReplayPanels(panels(), -20).items[0]?.observedFrom).toBe(120);
  });
});

describe('panels buffer', () => {
  it('stamps events on the page clock and hands over only what changed', () => {
    let now = 1000;
    const buffer = createPanelsBuffer(() => now);
    buffer.set('local-store', { title: 'Local store', chips: [{ label: 'sync', state: 'enabled' }] });
    now = 1250;
    buffer.event('local-store', { label: 'tasks ready', level: 'info', data: { rows: 412 } });
    const first = buffer.take();
    expect(first?.[0]).toMatchObject({
      id: 'local-store',
      observedFrom: 1000,
      title: 'Local store',
      events: [{ at: 1250, label: 'tasks ready' }],
    });
    expect(buffer.take()).toBeUndefined();
  });

  it('ignores bad ids, empty labels and a ninth panel', () => {
    const buffer = createPanelsBuffer();
    buffer.event('Bad Id', { label: 'x' });
    buffer.event('ok', { label: '' });
    for (let i = 0; i < 10; i++) buffer.event(`p${i}`, { label: 'e' });
    expect(buffer.take()).toHaveLength(PANEL_CAPS.panels);
  });

  it('drops the oldest events past the cap and counts them', () => {
    let now = 0;
    const buffer = createPanelsBuffer(() => now++);
    for (let i = 0; i < PANEL_CAPS.events + 5; i++) buffer.event('a', { label: `e${i}` });
    const panel = buffer.take()?.[0];
    expect(panel?.events).toHaveLength(PANEL_CAPS.events);
    expect(panel?.dropped).toBe(5);
    expect(panel?.events?.[0].label).toBe('e5');
  });

  it('keeps the recorder caps equal to the format limits', () => {
    for (const key of [
      'panels',
      'titleLength',
      'columns',
      'rows',
      'chips',
      'events',
      'labelLength',
      'kindLength',
      'dataKeys',
      'bytes',
    ] as const) {
      expect(PANEL_CAPS[key]).toBe(PANEL_LIMITS[key]);
    }
  });

  it('merges chunks, finishes on the replay clock and passes the validator', () => {
    const into = new Map<string, PanelsChunk[number]>();
    mergePanelsChunk(into, [{ id: 'a', title: 'A', observedFrom: 4800, events: [{ at: 5000, label: 'two' }] }]);
    mergePanelsChunk(into, [
      { id: 'a', observedFrom: 3900, chips: [{ label: 'c', state: 'ok' }], events: [{ at: 4000, label: 'one' }], dropped: 2 },
    ]);
    const out = finishPanels(into.values(), 3000);
    expect(out?.items[0]).toMatchObject({ id: 'a', title: 'A', observedFrom: 900, dropped: 2, chips: [{ label: 'c' }] });
    expect(out?.items[0]?.events?.map((e) => [e.at, e.label])).toEqual([
      [1000, 'one'],
      [2000, 'two'],
    ]);
    expect(() => assertReplayPanels(out)).not.toThrow();
    expect(finishPanels([], 0)).toBeUndefined();
  });
});
