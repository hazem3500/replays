import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { defaultStory } from '../src/client/viewer/overview/story/default-story.ts';
import { aggregateAt, bucketed, seriesPoints } from '../src/client/viewer/overview/story/series.ts';
import { assertOverview } from '../src/shared/overview.ts';
import type { ReplayBundle } from '../src/shared/replay.ts';
import { lintStory, parseStory, redactStorySource, StorySyntaxError } from '../src/shared/story.ts';
import { appendNote, changedBlocks, pinnedConflicts } from '../src/shared/story-write.ts';

const sample = (name: string) => readFile(join(import.meta.dirname, '../sample', name), 'utf8');
const story = (...body: string[]) => ['---', 'story: 1', '---', ...body].join('\n');
const errorOf = (source: string) => {
  try {
    parseStory(source);
    return 'parsed';
  } catch (error) {
    if (!(error instanceof StorySyntaxError)) throw error;
    return `${error.line}:${error.column} ${error.reason}`;
  }
};

describe('story parser', () => {
  it('parses the demo-shop story into moments, data blocks, a condition and a note', async () => {
    const doc = parseStory(await sample('demo-shop.story.md'));
    expect(doc.verdict?.result).toBe('fail');
    expect(doc.follow).toBe('lyrics');
    const types = doc.nodes.map((node) => node.type);
    expect(types.filter((type) => type === 'moment')).toHaveLength(6);
    expect(types).toEqual(expect.arrayContaining(['counter', 'track', 'chart', 'when', 'note', 'text']));
    const failure = doc.nodes.find((node) => node.type === 'moment' && node.target.step === 14);
    expect(failure).toMatchObject({ target: { at: 7100, tab: 'network', filter: 'failed' } });
    expect(lintStory(await sample('demo-shop.story.md')).filter((problem) => problem.severity === 'error')).toEqual([]);
  });

  it('reports the line and column of the first error', () => {
    expect(errorOf(story('::moment[0:07.1]{tab=nope} Title'))).toMatch(/^4:\d+ tab must be/);
    expect(errorOf(story('::chart{series=network.requests agg=latest}'))).toMatch(/^4:\d+ agg=latest needs a value series/);
    expect(errorOf(story('::counter{series=perf.cpu}'))).toBe('parsed');
    expect(errorOf(story(':::when{from=0:02}', 'text'))).toMatch(/^4:1 this :::when is never closed/);
    expect(errorOf('# no front matter')).toMatch(/^1:1 a story starts with front matter/);
  });

  it('never lets raw HTML or script links through', () => {
    expect(errorOf(story('Hello <b onclick="x()">there</b>'))).toMatch(/^4:7 raw HTML is not allowed/);
    expect(errorOf(story('<script>alert(1)</script>'))).toMatch(/^4:1 raw HTML is not allowed/);
    const verdict = errorOf(story('Go [here](javascript:alert(1))'));
    if (verdict === 'parsed')
      expect(JSON.stringify(parseStory(story('Go [here](javascript:alert(1))')))).not.toContain('"href":"javascript:');
    else expect(verdict).toMatch(/^4:\d+ /);
  });

  it('is accepted as overview version 2 and redacts sentences, not directives', async () => {
    const source = await sample('demo-shop.story.md');
    expect(() => assertOverview({ version: 2, format: 'story', source })).not.toThrow();
    const redacted = redactStorySource(source, (line) => line.replaceAll('SPRING10', '[code]'));
    expect(redacted).toContain('::moment[0:07.1]{step=14 tab=network filter=failed}');
    expect(redacted).not.toContain('answers 404 in 7 ms.\nSPRING10');
    expect(() => parseStory(redacted)).not.toThrow();
  });
});

describe('story writers', () => {
  it('appends a note that never breaks the story and gets a fresh id', async () => {
    const source = await sample('demo-shop.story.md');
    const once = appendNote(source, { at: 7200, text: 'Look <here>\n::moment', by: 'person' });
    const twice = appendNote(once, { at: 7200, text: 'Again', by: 'person' });
    const notes = parseStory(twice).nodes.filter((node) => node.type === 'note');
    expect(notes.map((note) => note.id)).toEqual(['n-seed', 'n-7200', 'n-7200-2']);
    expect(twice).not.toContain('<here>');
  });

  it('refuses an agent rewrite that changes a block a person pinned', () => {
    const before = story('::moment[0:01]{id=a} One', '::moment[0:02]{id=b} Two');
    const after = story('::moment[0:01]{id=a} One, reworded', '::moment[0:02]{id=b} Two');
    expect(changedBlocks(before, after)).toEqual(['a']);
    expect(pinnedConflicts(before, after, ['a', 'b'])).toEqual(['a']);
    expect(pinnedConflicts(before, after, ['b'])).toEqual([]);
  });
});

describe('story data', () => {
  it('builds a deterministic default story from the demo-shop run', async () => {
    const bundle = JSON.parse(await sample('demo-shop.json')) as ReplayBundle;
    const data = {
      steps: bundle.steps,
      requests: bundle.network.map((row) => ({
        at: row.at,
        method: row.method,
        url: row.url,
        failed: row.status >= 400,
        status: row.status,
      })),
      console: bundle.console.map((entry) => ({ at: entry.at, level: entry.level, message: entry.message })),
    };
    const text = defaultStory(data, bundle.meta.title);
    expect(defaultStory(data, bundle.meta.title)).toBe(text);
    expect(text).toContain('::verdict[fail] 1 request failed and 1 console error');
    expect(text).toContain('{step=14 tab=network filter=failed} Apply the coupon');
    expect(text).toContain('`GET /api/coupons/SPRING10` answered 404.');
    expect(lintStory(text).filter((problem) => problem.severity === 'error')).toEqual([]);

    const perf = { ...data, performance: bundle.performance };
    expect(seriesPoints('perf.fps', undefined, perf)).toBeUndefined();
    expect(seriesPoints('perf.cpu', undefined, perf)).toBeUndefined();
    const requests = seriesPoints('network.requests', undefined, perf) ?? [];
    expect(aggregateAt(requests, 'count', 5000)).toBe(7);
    expect(bucketed(requests, 'count', 1000, 9000).slice(0, 5)).toEqual([4, 0, 0, 0, 3]);
    const slow = seriesPoints('perf.interactions', undefined, perf) ?? [];
    expect(aggregateAt(slow, 'max', bundle.meta.duration ?? 9000)).toBeGreaterThan(100);
  });
});

describe('story authoring kit', () => {
  it('prints a schema whose directive examples parse', async () => {
    const { STORY_SCHEMA } = await import('../src/edit/overview-cli.ts');
    const body = [
      '::verdict[fail] Checkout fails.',
      '::moment[0:04.8]{step=2 tab=network filter=failed id=m1 until=0:06} The lookup fails',
      '::still[0:05] The error',
      '::action[Show it]{seek=0:05 tab=console filter=error}',
      '::note[0:05]{by=agent id=n1} A note.',
      '::counter{series=network.failed agg=count label="Failed" good=zero}',
      '::chart{series=perf.interactions agg=max bucket=250ms label="Input delay"}',
      '::track{series="steps network.failed console.errors"}',
      ':::when{from=0:04 to=0:06 playing=true}',
      'Shown while true.',
      ':::',
    ];
    expect(errorOf(story(...body))).toBe('parsed');
    for (const name of ['verdict', 'moment', 'still', 'action', 'note', 'counter', 'chart', 'track', 'when'])
      expect(STORY_SCHEMA).toContain(`::${name}`);
    expect(STORY_SCHEMA).not.toMatch(/[–—]/);
  });
});
