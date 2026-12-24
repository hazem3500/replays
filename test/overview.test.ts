import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { currentBeat, matchTimes, type OverviewData, resolveOverview, statTone } from '../src/client/viewer/overview/resolve.ts';
import { withRun } from '../src/server/store/suite-changes.ts';
import {
  assertOverview,
  OVERVIEW_LIMITS,
  type OverviewChip,
  type OverviewSpec,
  type OverviewSpecV1,
  parseOverviewMatch,
  redactOverview,
} from '../src/shared/overview.ts';
import type { ReviewSuite } from '../src/shared/review-suite.ts';
import { overviewArgument } from '../src/suite/cli-io.ts';
import { parsePlan } from '../src/suite/plan.ts';

const fixture = async (): Promise<OverviewSpecV1> => {
  const text = await readFile(join(import.meta.dirname, '../sample/overview-live-sync.json'), 'utf8');
  const parsed: unknown = JSON.parse(text);
  assertOverview(parsed);
  if (parsed.version !== 1) throw new Error('expected a v1 overview');
  return parsed;
};
const accepted = (value: unknown) => {
  try {
    assertOverview(value);
    return 'accepted';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};
const beats = (...list: unknown[]) => ({ version: 1, blocks: [{ type: 'beats', beats: list }] });

const step = (at: number, label: string) => ({ at, kind: 'click', label });
const request = (at: number, method: string, url: string, failed = false) => ({ at, method, url, failed });
const log = (at: number, level: string, message: string) => ({ at, level, message });

describe('overview specs', () => {
  it('accepts the live-sync example', async () => {
    expect(accepted(await fixture())).toBe('accepted');
  });

  it('rejects what it cannot draw, naming the field', () => {
    expect(accepted({ version: 3, blocks: [] })).toContain('version');
    expect(accepted({ version: 1, blocks: [{ type: 'script', code: 'x' }] })).toContain('blocks[0].type');
    expect(accepted({ version: 1, blocks: [{ type: 'stat', label: 'x', count: 'tracking' }] })).toContain(
      'steps, network:<pattern> or console:<pattern>',
    );
    expect(accepted(beats({ title: 'No time' }))).toContain('needs an at time or a step index');
    expect(accepted(beats({ at: -1, title: 'Early' }))).toContain('.at');
    expect(accepted(beats({ at: 0, title: 'x', extra: true }))).toContain('extra');
    expect(accepted(beats({ at: 0, title: 'x', chips: Array.from({ length: 5 }, () => ({ match: 'steps' })) }))).toContain('chips');
    expect(accepted(beats({ at: 0, title: 'one\ntwo' }))).toContain('plain text');
  });

  it('caps blocks, beats and total size', () => {
    const many = Array.from({ length: OVERVIEW_LIMITS.blocks + 1 }, () => ({ type: 'note', text: 'x' }));
    expect(accepted({ version: 1, blocks: many })).toContain('blocks');
    const tooMany = beats(...Array.from({ length: OVERVIEW_LIMITS.beats + 1 }, () => ({ at: 0, title: 'x' })));
    expect(accepted(tooMany)).toContain('beats');
    const fat = { at: 0, title: 'x'.repeat(80), note: 'y'.repeat(240) };
    const fatBlock = beats(...Array.from({ length: 60 }, () => fat)).blocks[0];
    expect(accepted({ version: 1, blocks: Array.from({ length: 12 }, () => fatBlock) })).toContain('KiB');
  });

  it('strips emails, tokens and query strings from the text people read, and leaves matchers alone', () => {
    const spec = redactOverview({
      version: 1,
      blocks: [
        { type: 'note', text: 'Ask ada@example.com about https://x.test/a?token=abc' },
        { type: 'stat', label: 'Polls', count: 'network:GET api/current?x' },
      ],
    });
    if (spec.version !== 1) throw new Error('expected a v1 overview');
    const [note, stat] = spec.blocks;
    expect(JSON.stringify(note)).not.toContain('ada@example.com');
    expect(JSON.stringify(note)).not.toContain('token=abc');
    expect(stat).toMatchObject({ count: 'network:GET api/current?x' });
  });
});

const matcherData: OverviewData = {
  steps: [step(0, 'a'), { ...step(500, 'folded'), folded: true }, { at: 900, kind: 'stop', label: 'end' }, step(1000, 'b')],
  requests: [
    request(100, 'GET', 'https://api.test/api/current'),
    request(200, 'POST', 'https://api.test/api/items'),
    request(300, 'GET', 'https://api.test/api/current', true),
  ],
  console: [log(150, 'error', 'boom'), log(250, 'info', 'live update received'), log(350, 'warn', 'Live Update late')],
};

describe('overview matchers', () => {
  const data = matcherData;

  it('finds each kind of row, with methods, wildcards, levels and failures', () => {
    expect(matchTimes('steps', data)).toEqual([0, 1000]);
    expect(matchTimes('network:*', data)).toEqual([100, 200, 300]);
    expect(matchTimes('network:failed', data)).toEqual([300]);
    expect(matchTimes('network:GET api/current', data)).toEqual([100, 300]);
    expect(matchTimes('network:POST api/current', data)).toEqual([]);
    expect(matchTimes('console:error', data)).toEqual([150]);
    expect(matchTimes('console:live update', data)).toEqual([250, 350]);
    expect(parseOverviewMatch('Console: Warn').kind).toBe('console');
  });

  it('counts nothing for a matcher it cannot read, never throwing into the panel', () => {
    expect(matchTimes('nonsense', data)).toEqual([]);
  });
});

const storyData: OverviewData = {
  steps: [step(0, 'open'), step(2000, 'start'), step(5000, 'stop')],
  requests: [
    request(1000, 'GET', 'https://api.test/a'),
    request(2500, 'GET', 'https://api.test/api/current'),
    request(2600, 'GET', 'https://api.test/api/current', true),
  ],
  console: [log(5100, 'error', 'late')],
};

const beatsOf = (spec: OverviewSpecV1, data: OverviewData) => {
  const [block] = resolveOverview(spec, data);
  if (block?.type !== 'beats') throw new Error('expected beats');
  return block.beats;
};

describe('resolved beats', () => {
  const data = storyData;
  const counts: OverviewChip[] = [
    { match: 'network:*', label: '# request(s)' },
    { match: 'network:failed', label: '# failed', tone: 'danger' },
  ];

  it('counts a chip only inside its beat, from the beat to the next one', () => {
    const list = beatsOf(
      {
        version: 1,
        blocks: [
          {
            type: 'beats',
            beats: [
              { at: 0, title: 'Open', chips: counts },
              { step: 1, title: 'Start', chips: counts },
              { step: 2, title: 'Stop', chips: [{ match: 'console:error' }] },
            ],
          },
        ],
      },
      data,
    );
    expect(list.map((beat) => beat.from)).toEqual([0, 2000, 5000]);
    expect(list[0]?.chips).toEqual([{ text: '1 request' }]);
    expect(list[1]?.chips).toEqual([{ text: '2 requests' }, { text: '1 failed', tone: 'danger' }]);
    expect(list[2]?.chips).toEqual([{ text: '1 error' }]);
    expect(list[1]).toMatchObject({ step: 1 });
  });

  it('puts a beat at its step time and drops one whose step does not exist', () => {
    const list = beatsOf(
      {
        version: 1,
        blocks: [
          {
            type: 'beats',
            beats: [
              { step: 9, title: 'Gone' },
              { step: 2, title: 'Stop' },
              { at: 100, title: 'Early' },
            ],
          },
        ],
      },
      data,
    );
    expect(list.map((beat) => beat.title)).toEqual(['Early', 'Stop']);
  });

  it('gives every beat its own key even when beats share a start time', () => {
    const list = beatsOf(
      {
        version: 1,
        blocks: [
          {
            type: 'beats',
            beats: [
              { at: 5, title: 'A' },
              { at: 5, title: 'A' },
            ],
          },
        ],
      },
      data,
    );
    expect(new Set(list.map((beat) => beat.id)).size).toBe(2);
  });

  it('highlights the last beat that has started, and the final one at the end', () => {
    const list = [0, 2000, 5000].map((from) => ({ id: String(from), from, title: '', chips: [] }));
    expect(currentBeat(list, 0, 8000)).toBe(0);
    expect(currentBeat(list, 1999, 8000)).toBe(0);
    expect(currentBeat(list, 2000, 8000)).toBe(1);
    expect(currentBeat(list, 8000, 8000)).toBe(2);
    expect(currentBeat([], 0, 8000)).toBe(-1);
  });
});

const reads = (extra: Record<string, unknown>) => ({ type: 'stat', label: 'Reads', count: 'network:GET api/items', ...extra });

describe('a stat that starts counting part-way', () => {
  const data: OverviewData = {
    steps: [
      { at: 0, kind: 'click', label: 'Open' },
      { at: 3000, kind: 'click', label: 'Reconnect' },
    ],
    requests: [request(1000, 'GET', 'https://shop.test/api/items'), request(3500, 'GET', 'https://shop.test/api/items')],
    console: [],
  };
  const counted = (extra: Record<string, unknown>) => {
    const [block] = resolveOverview(
      { version: 1, blocks: [{ type: 'stat', label: 'Reads', count: 'network:GET api/items', ...extra }] },
      data,
    );
    return block?.type === 'stat' ? block.ats : undefined;
  };

  it('accepts a start, a headline mark and a better direction', () => {
    expect(accepted({ version: 1, blocks: [reads({ fromStep: 1, headline: true, better: 'lower' })] })).toBe('accepted');
  });

  it('rejects a start given both as a time and as a step', () => {
    expect(accepted({ version: 1, blocks: [reads({ from: 10, fromStep: 1 })] })).toContain('from or fromStep');
  });

  it('rejects a second headline', () => {
    expect(accepted({ version: 1, blocks: [reads({ headline: true }), reads({ headline: true })] })).toContain('one headline');
  });

  it('counts only rows at or after its step', () => {
    expect(counted({ fromStep: 1 })).toEqual([3500]);
  });

  it('counts nothing when the recording has no such step', () => {
    expect(counted({ fromStep: 7 })).toEqual([]);
  });

  it('still counts the whole recording without a start', () => {
    expect(counted({})).toEqual([1000, 3500]);
  });
});

describe('resolved stats and the live-sync example', () => {
  it('keeps stat times so the panel counts only up to the playhead, and a note waits for its time', () => {
    const [stat, note] = resolveOverview(
      {
        version: 1,
        blocks: [
          { type: 'stat', label: 'Polls', count: 'network:GET api/current', good: 'zero' },
          { type: 'note', text: 'Later', from: 3000 },
        ],
      },
      storyData,
    );
    expect(stat).toMatchObject({ type: 'stat', ats: [2500, 2600] });
    expect(note).toMatchObject({ type: 'note', from: 3000 });
  });

  it('flags a stat only on its bad side', () => {
    expect(statTone('zero', 1)).toBe('danger');
    expect(statTone('zero', 0)).toBeUndefined();
    expect(statTone('nonzero', 0)).toBe('danger');
    expect(statTone('nonzero', 2)).toBeUndefined();
    expect(statTone(undefined, 9)).toBeUndefined();
  });

  it('tells the live-sync story from the example', async () => {
    const sync: OverviewData = {
      steps: [0, 1000, 2000, 3000, 4000, 5000].map((at) => step(at, 'step')),
      requests: [request(1500, 'POST', 'https://api.test/api/items'), request(3200, 'GET', 'https://api.test/api/current', true)],
      console: [log(2100, 'info', 'live update: entry changed')],
    };
    const blocks = resolveOverview(await fixture(), sync);
    expect(blocks.map((block) => block.type)).toEqual(['note', 'stat', 'stat', 'stat', 'beats']);
    const last = blocks.at(-1);
    if (last?.type !== 'beats') throw new Error('expected beats');
    expect(last.beats.map((beat) => beat.title)).toEqual([
      'Both windows open',
      'B starts it',
      'B edits the description',
      'B stops it',
      'B resumes it',
      'B switches to another entry',
    ]);
  });
});

describe('overview from the CLI, plans and stored runs', () => {
  const spec: OverviewSpec = { version: 1, blocks: [{ type: 'note', text: 'Hello' }] };
  const run = { id: 'a', title: 'A', url: 'https://example.com/', steps: [] };
  const suite: ReviewSuite = { version: 1, id: 's', title: 'S', createdAt: '2026-11-12T10:00:00.000Z', runs: [] };
  const base = { id: 'r', label: 'R', sequence: 1, startedAt: '2026-11-12T10:00:00.000Z', status: 'running' as const };

  it('reads @file JSON, and none clears', async () => {
    expect(await overviewArgument('')).toBeUndefined();
    expect(await overviewArgument('none')).toEqual({ version: 1, blocks: [] });
    const dir = await mkdtemp(join(tmpdir(), 'overview-'));
    const file = join(dir, 'spec.json');
    await writeFile(file, JSON.stringify(spec));
    expect(await overviewArgument(`@${file}`)).toEqual(spec);
    await writeFile(file, '{');
    await expect(overviewArgument(`@${file}`)).rejects.toThrow('not valid JSON');
    await expect(overviewArgument('spec.json')).rejects.toThrow('--overview');
  });

  it('takes a spec on a plan run and names a bad one', () => {
    const plan = parsePlan({ id: 'p', title: 'P', runs: [{ ...run, overview: spec }] });
    expect(plan.runs[0]?.overview).toEqual(spec);
    expect(() => parsePlan({ id: 'p', title: 'P', runs: [{ ...run, overview: { version: 1, blocks: [{ type: 'x' }] } }] })).toThrow(
      'overview',
    );
  });

  it('keeps the spec when an update leaves it out, and clears it with an empty one', () => {
    const marked = withRun(suite, 'r', { ...base, overview: spec });
    expect(marked.runs[0]?.overview).toEqual(spec);
    expect(withRun(marked, 'r', { ...base, status: 'passed' }).runs[0]?.overview).toEqual(spec);
    expect(withRun(marked, 'r', { ...base, overview: { version: 1, blocks: [] } }).runs[0]).not.toHaveProperty('overview');
  });
});
