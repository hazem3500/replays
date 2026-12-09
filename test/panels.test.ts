import { describe, expect, it } from 'vitest';

import { createPanelsBuffer, finishPanels, mergePanelsChunk, PANEL_CAPS, type PanelsChunk } from '../src/recorder/panels-buffer.ts';
import { redactPanels, SECRET_KEY as RECORDER_SECRET_KEY } from '../src/recorder/panels-redact.ts';
import {
  assertReplayPanels,
  PANEL_LIMITS,
  redactReplayPanels,
  SECRET_KEY,
  type ReplayPanel,
  type ReplayPanelEvent,
  type ReplayPanels,
} from '../src/shared/panels.ts';
import { assertReplayBundle } from '../src/shared/replay.ts';
import { replay } from './fixtures.ts';

const event: ReplayPanelEvent = { at: 180, label: 'tasks ready', level: 'info', kind: 'load', data: { rows: 412, ms: 180 } };
const summary: NonNullable<ReplayPanel['summary']> = {
  columns: ['collection', 'rows', 'state'],
  rows: [
    ['tasks', 412, 'ready'],
    ['tags', 12, 'stale'],
  ],
  status: ['ok', 'warn'],
};
const item: ReplayPanel = {
  id: 'local-store',
  title: 'Local store',
  observedFrom: 100,
  summary,
  chips: [{ label: 'sync', state: 'enabled' }],
  events: [event],
};
const panels = (): ReplayPanels => structuredClone({ version: 1, items: [item] });

const withItem = (patch: Record<string, unknown>): unknown => ({ version: 1, items: [{ ...item, ...patch }] });
const withSummary = (patch: Record<string, unknown>) => withItem({ summary: { ...summary, ...patch } });
const withEvent = (patch: Record<string, unknown>) => withItem({ events: [{ ...event, ...patch }] });
const firstItem = (value: ReplayPanels): ReplayPanel => {
  const [first] = value.items;
  if (!first) throw new Error('no panel');
  return first;
};
const firstEvent = (value: ReplayPanels): ReplayPanelEvent => {
  const [first] = firstItem(value).events ?? [];
  if (!first) throw new Error('no event');
  return first;
};
const range = (length: number) => Array.from({ length }, (_unused, i) => i);

describe('assertReplayPanels', () => {
  it('accepts a full panel and a bundle that carries it', () => {
    expect(() => assertReplayPanels(panels())).not.toThrow();
    expect(() => assertReplayBundle({ ...replay(), panels: panels() })).not.toThrow();
  });

  it('accepts snapshots from observedFrom on, two at the same moment included', () => {
    const snapshots = [
      { at: 100, chips: [] },
      { at: 400, summary },
      { at: 400, chips: [{ label: 'sync', state: 'ok' }] },
    ];
    expect(() => assertReplayPanels(withItem({ snapshots }))).not.toThrow();
  });

  it('accepts a bundle without panels', () => {
    expect(() => assertReplayBundle(replay())).not.toThrow();
  });

  it.each<[string, unknown]>([
    ['an unknown key', { ...panels(), extra: 1 }],
    ['an unknown panel key', withItem({ extra: 1 })],
    ['version 2', { ...panels(), version: 2 }],
    ['a bad id', withItem({ id: 'Local Store' })],
    ['a long title', withItem({ title: 'x'.repeat(PANEL_LIMITS.titleLength + 1) })],
    ['duplicate ids', { version: 1, items: [item, item] }],
    ['nine panels', { version: 1, items: range(9).map((i) => ({ id: `p${i}`, title: 'p', observedFrom: 0 })) }],
    ['seven columns', withSummary({ columns: range(7).map((i) => `c${i}`), rows: [], status: undefined })],
    ['a ragged row', withSummary({ rows: [...summary.rows, ['only one']] })],
    ['an object cell', withSummary({ rows: [[{ a: 1 }, 1, 'b']] })],
    ['201 rows', withSummary({ rows: range(201).map(() => ['a', 1, 'b']), status: undefined })],
    ['a bad row status', withSummary({ status: ['nope'] })],
    ['a bad chip state', withItem({ chips: [{ label: 'sync', state: 'maybe' }] })],
    ['a missing observedFrom', withItem({ observedFrom: undefined })],
    ['a negative observedFrom', withItem({ observedFrom: -1 })],
    ['a negative event time', withEvent({ at: -1 })],
    ['a bad level', withEvent({ level: 'fatal' })],
    ['a long label', withEvent({ label: 'x'.repeat(PANEL_LIMITS.labelLength + 1) })],
    ['13 data keys', withEvent({ data: Object.fromEntries(range(13).map((i) => [`k${i}`, i])) })],
    ['nested data', withEvent({ data: { a: { b: 1 } } })],
    ['2001 events', withItem({ events: range(2001).map((i) => ({ at: i, label: 'e' })) })],
    ['a snapshot before observedFrom', withItem({ snapshots: [{ at: 99, chips: [] }] })],
    ['snapshots out of order', withItem({ snapshots: [{ at: 300 }, { at: 200 }] })],
    ['an unknown snapshot key', withItem({ snapshots: [{ at: 200, events: [] }] })],
    ['a ragged snapshot row', withItem({ snapshots: [{ at: 200, summary: { ...summary, rows: [['only one']] } }] })],
    ['a bad snapshot chip state', withItem({ snapshots: [{ at: 200, chips: [{ label: 'sync', state: 'maybe' }] }] })],
    ['101 snapshots', withItem({ snapshots: range(101).map((i) => ({ at: 100 + i })) })],
  ])('rejects %s', (_name, value) => {
    expect(() => assertReplayPanels(value)).toThrow(/\S/);
  });

  it('rejects non-plain JSON', () => {
    expect(() => assertReplayPanels(Object.assign(Object.create({ inherited: 1 }), panels()))).toThrow(/plain JSON|object/);
    expect(() => assertReplayPanels([])).toThrow(/plain JSON|object/);
    expect(() => assertReplayPanels(null)).toThrow(/plain JSON|object/);
  });

  it('rejects a track over 256 KiB', () => {
    const events = range(700).map((i) => ({
      at: i,
      label: 'x'.repeat(PANEL_LIMITS.labelLength),
      data: { a: 'y'.repeat(PANEL_LIMITS.dataValueLength) },
    }));
    const big = { version: 1, items: range(4).map((p) => ({ id: `p${p}`, title: 'p', observedFrom: 0, events })) };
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
    const out = redactReplayPanels(input);
    expect(firstItem(out).summary?.rows).toEqual([['https://api.example.com/v1/tasks'], ['/api/tags']]);
    expect(firstEvent(out).label).toBe('GET https://api.example.com/v1/tasks done');
    expect(firstEvent(out).data).toEqual({ path: '/api/tasks', rows: 3 });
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
    const out = redactReplayPanels(input);
    expect(firstItem(out).summary?.rows[0]).toEqual([null, null, 0]);
    expect(firstEvent(out).data).toEqual({ rows: 1 });
    expect(() => assertReplayPanels(redactReplayPanels(input))).not.toThrow();
  });

  it('masks a snapshot the same way as the panel state', () => {
    const input: ReplayPanels = {
      version: 1,
      items: [
        {
          id: 'who',
          title: 'Who',
          observedFrom: 0,
          snapshots: [
            {
              at: 5,
              summary: { columns: ['who', 'url'], rows: [['ada@example.com', '/a?sig=1']] },
              chips: [{ label: 'ada@example.com', state: 'ok' }],
            },
          ],
        },
      ],
    };
    const [snapshot] = firstItem(redactReplayPanels(input)).snapshots ?? [];
    expect(snapshot?.summary?.rows).toEqual([[null, '/a']]);
    expect(snapshot?.chips?.[0]?.label).toBe('[redacted]');
    expect(snapshot?.at).toBe(5);
  });

  it('applies host rules and the sanitizer pass', () => {
    const out = redactReplayPanels(panels(), { text: [{ pattern: 'tasks', replace: 'items' }] });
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
    const recorder = redactPanels(input);
    const shared = redactReplayPanels(input);
    expect(firstItem(recorder).summary?.rows).toEqual(firstItem(shared).summary?.rows);
    expect(firstEvent(recorder).label).toBe(firstEvent(shared).label);
    expect(firstEvent(recorder).data).toEqual(firstEvent(shared).data);
    expect(firstEvent(recorder).data).toEqual({ rows: 2 });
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
    expect(panel?.events?.[0]?.label).toBe('e5');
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

describe('panel kind and size caps', () => {
  const secretKind = 'token=abcdef1234567890abcdef1234567890 https://x.test/p?code=zzz';

  it('masks secrets in an event kind in both redactors', () => {
    const dirty = withEvent({ kind: secretKind }) as ReplayPanels;
    expect(firstEvent(redactReplayPanels(dirty)).kind).not.toContain('abcdef1234567890');
    expect(firstEvent(redactReplayPanels(dirty)).kind).not.toContain('code=zzz');
    expect(firstEvent(redactPanels(dirty)).kind).not.toContain('abcdef1234567890');
    expect(firstEvent(redactPanels(dirty)).kind).not.toContain('code=zzz');
  });

  it('trims an oversized summary when no events are left to drop', () => {
    const rows = range(PANEL_LIMITS.rows).map((i) => [`row-${i}`.padEnd(190, 'x'), i, 'ready']);
    const chunk: PanelsChunk = [
      { id: 'big', title: 'Big', observedFrom: 0, summary: { columns: ['a', 'b', 'c'], rows } } as PanelsChunk[number],
    ];
    const result = finishPanels(chunk, 0);
    const bytes = new TextEncoder().encode(JSON.stringify(result)).length;
    expect(bytes).toBeLessThanOrEqual(PANEL_CAPS.bytes);
    expect(() => assertReplayPanels(result)).not.toThrow();
  });

  it('sheds chips when only chips can still break the cap, measuring after redaction', () => {
    const chips = range(PANEL_LIMITS.chips).map(() => ({ label: 'a@b.co '.repeat(18), state: 'ok' as const }));
    const chunk = range(PANEL_LIMITS.panels).map((i) => ({ id: `p${i}`, title: `P${i}`, observedFrom: 0, chips })) as PanelsChunk;
    const raw = { version: 1 as const, items: chunk.map((panel) => ({ ...panel, title: panel.title! })) };
    expect(new TextEncoder().encode(JSON.stringify(raw)).length).toBeLessThan(PANEL_CAPS.bytes);
    expect(new TextEncoder().encode(JSON.stringify(redactPanels(raw))).length).toBeGreaterThan(PANEL_CAPS.bytes);
    const result = finishPanels(chunk, 0, redactPanels);
    expect(JSON.stringify(result)).not.toContain('a@b.co');
    expect(new TextEncoder().encode(JSON.stringify(result)).length).toBeLessThanOrEqual(PANEL_CAPS.bytes);
    expect(() => assertReplayPanels(result)).not.toThrow();
  });
});
