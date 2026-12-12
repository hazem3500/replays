import { describe, expect, it } from 'vitest';

import { fillTokens, isShown, liveState, stepIndexAt } from '../src/client/viewer/overview/blocks/playback.ts';
import { defaultOverview } from '../src/shared/overview-default.ts';
import { applyOverviewWrite, parseOverviewWrite } from '../src/shared/overview-doc.ts';
import { assertOverviewV2, type BlockV2, counterAt, resolveSeries, type SeriesSource } from '../src/shared/overview-v2.ts';

const steps = [
  { at: 1000, label: 'Open the cart', kind: 'click' },
  { at: 3000, label: 'Apply the coupon', kind: 'click' },
] as unknown as SeriesSource['steps'];

const source: SeriesSource = {
  steps,
  console: [],
  performance: undefined,
  requests: [
    { at: 500, method: 'GET', url: '/api/cart', status: 200, failed: false },
    { at: 3100, method: 'POST', url: '/api/coupons/SPRING10', status: 404, failed: true },
    { at: 3200, method: 'POST', url: '/api/coupons/SPRING10', status: 404, failed: true },
  ],
};

const input = (time: number) => ({ time, duration: 5000, step: stepIndexAt(steps, time), playing: true });

describe('overview writes', () => {
  const agentBlock: BlockV2 = { id: 'v', type: 'verdict', tone: 'fail', title: 'Coupon rejected' };

  it('keeps a human edit through an agent re-run', () => {
    const first = applyOverviewWrite(undefined, { op: 'set', writer: 'agent', blocks: [agentBlock] });
    if (!first.ok) throw new Error('first write failed');
    const edited = applyOverviewWrite(first.doc, { op: 'patch', writer: 'human', id: 'v', patch: { title: 'Coupon rejected by the API' } });
    if (!edited.ok) throw new Error('edit failed');
    expect(edited.doc.blocks[0]).toMatchObject({ by: 'human', pinned: true, title: 'Coupon rejected by the API' });
    const rerun = applyOverviewWrite(edited.doc, {
      op: 'set',
      writer: 'agent',
      blocks: [
        { ...agentBlock, title: 'Agent title' },
        { id: 'n', type: 'note', text: 'hi' },
      ],
    });
    if (!rerun.ok) throw new Error('rerun failed');
    expect(rerun.kept).toEqual(['v']);
    expect(rerun.doc.blocks.map((block) => block.id)).toEqual(['v', 'n']);
    expect(rerun.doc.blocks[0]).toMatchObject({ title: 'Coupon rejected by the API' });
  });

  it('refuses a stale revision and an agent patch of a pinned block', () => {
    const first = applyOverviewWrite(undefined, { op: 'set', writer: 'human', blocks: [{ ...agentBlock, pinned: true }] });
    if (!first.ok) throw new Error('first write failed');
    expect(applyOverviewWrite(first.doc, { op: 'remove', writer: 'human', id: 'v', ifRev: 0 })).toMatchObject({
      ok: false,
      conflict: 'stale',
    });
    expect(applyOverviewWrite(first.doc, { op: 'patch', writer: 'agent', id: 'v', patch: { title: 'x' } })).toMatchObject({
      ok: false,
      conflict: 'pinned',
    });
    expect(applyOverviewWrite(first.doc, { op: 'patch', writer: 'agent', id: 'v', patch: { title: 'x' }, force: true })).toMatchObject({
      ok: true,
    });
  });

  it('rejects unsafe links and unknown writers', () => {
    expect(() => parseOverviewWrite({ op: 'set', writer: 'bot', blocks: [] })).toThrow(/writer/);
    expect(() =>
      assertOverviewV2({
        version: 2,
        blocks: [{ id: 'c', type: 'callout', tone: 'info', title: 't', action: { do: 'link', href: 'javascript:alert(1)' } }],
      }),
    ).toThrow();
  });
});

describe('playback as input', () => {
  it('shows a block only inside its window and ticks it once passed', () => {
    const block: BlockV2 = { id: 'c', type: 'callout', tone: 'warn', title: 'Coupon', when: { step: 'Apply the coupon' } };
    expect(isShown(block, input(2000), steps, false)).toBe(false);
    expect(isShown(block, input(3500), steps, false)).toBe(true);
    expect(isShown(block, input(2000), steps, true)).toBe(true);
    const moment: BlockV2 = { id: 'm', type: 'moment', at: 3100, title: '404' };
    expect([liveState(moment, input(3000), steps), liveState(moment, input(3200), steps), liveState(moment, input(4700), steps)]).toEqual([
      'future',
      'current',
      'past',
    ]);
  });

  it('limits a block to one compare column', () => {
    const block: BlockV2 = { id: 'n', type: 'note', text: 'base only', side: 'base' };
    expect(isShown(block, { ...input(0), side: 'head' }, steps, false)).toBe(false);
    expect(isShown(block, { ...input(0), side: 'base' }, steps, false)).toBe(true);
  });

  it('fills tokens as plain text', () => {
    expect(fillTokens('Now: {step}, {count} so far <b>{other}</b>', input(3150), steps, 1)).toBe(
      'Now: Apply the coupon, 1 so far <b>{other}</b>',
    );
  });

  it('counts filtered requests up to the playhead', () => {
    const series = resolveSeries('network.requests', { method: 'POST', url: '*/api/coupons*' }, source);
    expect([
      counterAt(series.points, 'count', 3000),
      counterAt(series.points, 'count', 3150),
      counterAt(series.points, 'count', 5000),
    ]).toEqual([0, 1, 2]);
    expect(resolveSeries('perf.fps', undefined, source)).toMatchObject({ captured: false, points: [] });
  });

  it('builds a valid default from session facts', () => {
    expect(() => assertOverviewV2(defaultOverview({ ...source, duration: 5000 }))).not.toThrow();
  });
});
