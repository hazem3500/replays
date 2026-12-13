import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { changeOf, formatDelta, formatValue, median, takesOf } from '../src/client/viewer/overview/compare.ts';
import { guideFilters, guideWhere } from '../src/client/viewer/overview/guide-step.ts';
import { summaryVerdict } from '../src/client/viewer/overview/summary-verdict.ts';
import { GUIDE_LIMITS } from '../src/shared/overview-blocks.ts';
import { assertOverview, type OverviewSpec, redactOverview } from '../src/shared/overview.ts';

const accepted = (value: unknown) => {
  try {
    assertOverview(value);
    return 'accepted';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};
const spec = (...blocks: unknown[]) => ({ version: 1, blocks });
const verdict = { type: 'verdict', result: 'pass', title: 'Fewer client requests' };
const guide = (...steps: unknown[]) => spec({ type: 'guide', steps });

describe('overview guide blocks', () => {
  it('accepts the client-requests example', async () => {
    const text = await readFile(join(import.meta.dirname, '../sample/overview-client-requests.json'), 'utf8');
    expect(accepted(JSON.parse(text))).toBe('accepted');
  });

  it('accepts each block in its smallest form', () => {
    expect(accepted(spec(verdict))).toBe('accepted');
    expect(accepted(spec({ type: 'scorecard', rows: [{ label: 'Requests', baseline: 9, candidate: 6 }] }))).toBe('accepted');
    expect(accepted(guide({ title: 'Open Network', tab: 'network' }))).toBe('accepted');
    expect(accepted(guide({ title: 'Jump', at: 4800 }))).toBe('accepted');
    expect(accepted(spec({ type: 'scenarios', rows: [{ label: 'Load', baseline: 1, candidate: [1, 1] }] }))).toBe('accepted');
  });

  it('rejects what it cannot draw, naming the field', () => {
    expect(accepted(spec(verdict, verdict))).toContain('one verdict');
    expect(accepted(spec({ ...verdict, result: 'ok' }))).toContain('blocks[0].result');
    expect(accepted(guide({ title: 'Look', filter: 'clients', tab: 'performance' }))).toContain('needs tab network or console');
    expect(accepted(guide({ title: 'Nowhere' }))).toContain('needs a tab, an at time or a step index');
    expect(accepted(guide({ title: 'Look', tab: 'comments' }))).toContain('.tab');
    expect(accepted(spec({ type: 'scorecard', rows: [{ label: 'x', baseline: '9', candidate: 6 }] }))).toContain('rows[0].baseline');
    expect(accepted(spec({ type: 'scorecard', rows: [{ label: 'x', baseline: 1, candidate: 1, better: 'up' }] }))).toContain(
      'lower or higher',
    );
    expect(accepted(spec({ type: 'scenarios', rows: [{ label: 'x', baseline: [], candidate: 1 }] }))).toContain('one per take');
  });

  it('caps prose and list lengths', () => {
    expect(accepted(spec({ ...verdict, title: 'x'.repeat(GUIDE_LIMITS.verdictTitle + 1) }))).toContain('.title');
    expect(accepted(spec({ ...verdict, detail: 'x'.repeat(GUIDE_LIMITS.detail + 1) }))).toContain('.detail');
    expect(accepted(spec({ ...verdict, title: 'one\ntwo' }))).toContain('plain text');
    const steps = Array.from({ length: GUIDE_LIMITS.guideSteps + 1 }, () => ({ title: 'x', tab: 'network' }));
    expect(accepted(guide(...steps))).toContain(`1 to ${GUIDE_LIMITS.guideSteps}`);
    const rows = Array.from({ length: GUIDE_LIMITS.metrics + 1 }, () => ({ label: 'x', baseline: 1, candidate: 1 }));
    expect(accepted(spec({ type: 'scorecard', rows }))).toContain(`1 to ${GUIDE_LIMITS.metrics}`);
  });

  it('redacts the text people read and keeps numbers, tabs and filters', () => {
    const input: OverviewSpec = {
      version: 1,
      blocks: [
        { type: 'verdict', result: 'pass', title: 'Fewer requests', detail: 'Ask ada@example.com' },
        { type: 'guide', steps: [{ title: 'See https://x.test/a?token=abc', tab: 'network', filter: 'clients', at: 10 }] },
        { type: 'scenarios', rows: [{ label: 'Load', baseline: [9, 8], candidate: 6, note: 'ada@example.com saw it' }] },
      ],
    };
    const redacted = redactOverview(input);
    const text = JSON.stringify(redacted);
    expect(text).not.toContain('ada@example.com');
    expect(text).not.toContain('token=abc');
    expect(text).toContain('"filter":"clients"');
    expect(text).toContain('[9,8]');
  });

  it('redacts an email or token typed into a guide filter and keeps the keywords', () => {
    const token = 'abcdef0123456789abcdef0123456789';
    const filters = ['ada@example.com', token, 'failed', 'Slow', 'focus', 'error', 'warning', 'clients'];
    const redacted = redactOverview({
      version: 1,
      blocks: [{ type: 'guide', steps: filters.map((filter) => ({ title: 'x', tab: 'network', filter })) }],
    });
    if (redacted.version !== 1) throw new Error('expected a v1 overview');
    const block = redacted.blocks.find((candidate) => candidate.type === 'guide');
    const kept = (block && 'steps' in block ? block.steps : []).map((step) => step.filter);
    expect(JSON.stringify(kept)).not.toContain('ada@example.com');
    expect(JSON.stringify(kept)).not.toContain(token);
    expect(kept.slice(2)).toEqual(['failed', 'Slow', 'focus', 'error', 'warning', 'clients']);
  });
});

describe('guide steps', () => {
  it('turns a filter into the tab filters it stands for', () => {
    expect(guideFilters({ title: 'x', tab: 'network', filter: 'Failed' })).toEqual({
      network: { status: 'failed', type: 'all', text: '' },
    });
    expect(guideFilters({ title: 'x', tab: 'network', filter: 'clients' })).toEqual({
      network: { status: 'all', type: 'all', text: 'clients' },
    });
    expect(guideFilters({ title: 'x', tab: 'console', filter: 'warning' })).toEqual({ consoleLevel: 'warn', consoleText: '' });
    expect(guideFilters({ title: 'x', tab: 'console', filter: 'live update' })).toEqual({
      consoleLevel: 'all',
      consoleText: 'live update',
    });
    expect(guideFilters({ title: 'x', tab: 'performance' })).toEqual({});
  });

  it('says where a step goes on one line', () => {
    expect(guideWhere({ title: 'x', tab: 'network', filter: 'clients' }, 4800)).toBe('Network · clients · 0:04.8');
    expect(guideWhere({ title: 'x', tab: 'context' })).toBe('Context');
  });
});

describe('comparing numbers', () => {
  it('takes the median take', () => {
    expect(median(takesOf([9, 8, 9]))).toBe(9);
    expect(median(takesOf([1, 2, 3, 10]))).toBe(2.5);
    expect(median(takesOf(4))).toBe(4);
  });

  it('colours a change only when a direction is known', () => {
    expect(changeOf(9, 6, 'lower')).toBe('better');
    expect(changeOf(9, 6, 'higher')).toBe('worse');
    expect(changeOf(9, 6)).toBe('changed');
    expect(changeOf(6, 6, 'lower')).toBe('same');
  });

  it('formats values and deltas', () => {
    expect(formatValue(1240, 'ms')).toBe('1,240 ms');
    expect(formatDelta(9, 6)).toBe('−3 (−33%)');
    expect(formatDelta(1000, 1080, 'ms')).toBe('+80 ms (+8%)');
    expect(formatDelta(0, 2)).toBe('+2');
    expect(formatDelta(3, 3)).toBe('No change');
  });
});

describe('summary verdicts', () => {
  it('lifts the result line of a markdown summary into a short verdict', () => {
    const found = summaryVerdict('Checked: the **Projects** page on main and the PR.\n\nResult: Pass. Client requests drop from 9 to 6.');
    expect(found).toEqual({
      result: 'pass',
      label: 'Pass',
      title: 'Client requests drop from 9 to 6.',
      detail: 'the Projects page on main and the PR.',
    });
  });

  it('clips long result text and skips summaries with no result', () => {
    expect(summaryVerdict(`Result: Fail. ${'x'.repeat(300)}`)?.title.length).toBeLessThanOrEqual(GUIDE_LIMITS.verdictTitle);
    expect(summaryVerdict('Just some notes.')).toBeUndefined();
    expect(summaryVerdict()).toBeUndefined();
  });
});
