import { describe, expect, it } from 'vitest';

import type { GlanceSide } from '../src/client/viewer/overview/glance/content.ts';
import { planFit } from '../src/client/viewer/overview/glance/fit.ts';
import { burstGap, bursts, laneState, reachedIn } from '../src/client/viewer/overview/glance/hero.ts';
import { glanceModel } from '../src/client/viewer/overview/glance/model.ts';
import type { OverviewBlock, OverviewSpec } from '../src/shared/overview.ts';

const step = (at: number, label: string) => ({ at, kind: 'click' as const, label });
const get = (at: number, url = 'https://shop.test/api/orders') => ({ at, method: 'GET', url, failed: false, status: 200 });
const failed = (at: number, url = 'https://shop.test/api/session') => ({ at, method: 'GET', url, failed: true, status: 401 });
const v1 = (...blocks: OverviewBlock[]): OverviewSpec => ({ version: 1, blocks });

const STEPS = [step(100, 'Open the shop'), step(3000, 'Connection drops'), step(4000, 'Connection is back')];
const reads: OverviewBlock = {
  type: 'stat',
  label: 'Reads after reconnect',
  count: 'network:GET api/orders',
  fromStep: 2,
  headline: true,
  better: 'lower',
};
const failures: OverviewBlock = { type: 'stat', label: 'Failed requests', count: 'network:failed', good: 'zero' };

function side(id: string, requests: GlanceSide['data']['requests'], spec?: OverviewSpec, steps = STEPS): GlanceSide {
  return {
    id,
    name: id,
    colour: id === 'main' ? 1 : 2,
    baseline: id === 'main',
    focused: id !== 'main',
    duration: 20_000,
    facts: [],
    data: { steps, requests, console: [] },
    spec,
  };
}

const MAIN = [get(500), failed(900), get(15_000), get(15_050), get(15_100), get(15_150)];
const PR = [get(500), failed(900), get(9000), get(9050)];
const compared = (...blocks: OverviewBlock[]) => glanceModel([side('main', MAIN), side('pr', PR, v1(reads, ...blocks))]);
const totals = (model: ReturnType<typeof glanceModel>) => model.hero?.cells.map((cell) => cell.final);

describe('the number the verdict is about', () => {
  it('counts only rows at or after its step, on every recording from its own rows', () => {
    expect(totals(compared())).toEqual([4, 2]);
  });

  it('is not one of the rows listed under it', () => {
    expect(compared().rows.map((row) => row.label)).toEqual([]);
  });

  it('counts from a time when the author gives one instead of a step', () => {
    const timed: OverviewBlock = { type: 'stat', label: 'Reads', count: 'network:GET api/orders', from: 15_100, headline: true };
    expect(totals(glanceModel([side('main', MAIN, v1(timed))]))).toEqual([2]);
  });

  it('counts nothing on a recording that does not have the step', () => {
    const model = glanceModel([side('main', MAIN, undefined, STEPS.slice(0, 1)), side('pr', PR, v1(reads))]);
    expect(model.hero?.cells.map((cell) => [cell.missing, cell.final])).toEqual([
      [true, undefined],
      [undefined, 2],
    ]);
  });

  it('leaves a spec written before headlines exactly as it was listed', () => {
    const model = glanceModel([side('main', MAIN), side('pr', PR, v1({ type: 'stat', label: 'Requests', count: 'network:*' }))]);
    expect([model.hero, model.rows.map((row) => row.label)]).toEqual([undefined, ['Requests']]);
  });
});

const card = (candidate: number, label = 'Reads after reconnect', unit?: string): OverviewBlock => ({
  type: 'scorecard',
  baselineLabel: 'main',
  candidateLabel: 'pr',
  rows: [{ label, baseline: 4, candidate, ...(unit ? { unit } : {}) }],
});
const takes = (count: number): OverviewBlock => ({
  type: 'scenarios',
  baselineLabel: 'main',
  candidateLabel: 'pr',
  rows: [{ label: 'Short drop', baseline: Array.from({ length: count }, () => 4), candidate: Array.from({ length: count }, () => 2) }],
});

const marked = (label: string): OverviewSpec =>
  v1({ type: 'verdict', result: 'pass', title: label }, { type: 'stat', label, count: 'network:GET api/orders', headline: true });

describe('two recordings that each mark a headline', () => {
  const model = glanceModel([side('main', MAIN, marked('Main reads')), side('pr', PR, marked('PR reads'))]);

  it('draws the one marked by the recording the answer belongs to', () => {
    expect([model.verdicts.lead.title, model.hero?.label]).toEqual(['PR reads', 'PR reads']);
  });

  it('lists the other as an ordinary number', () => {
    expect(model.rows.map((row) => row.label)).toEqual(['Main reads']);
  });
});

describe('written results beside a counted headline', () => {
  it('drops a row that only repeats the counted totals from the panel', () => {
    expect(compared(card(2)).rows.map((row) => row.label)).toEqual([]);
  });

  it('keeps that row in the details', () => {
    expect(compared(card(2)).metrics.map((row) => row.label)).toContain('Reads after reconnect');
  });

  it('keeps a written row whose numbers differ from what was counted', () => {
    expect(compared(card(3)).rows.map((row) => row.label)).toEqual(['Reads after reconnect']);
  });

  it('keeps a result under another name whose numbers happen to match', () => {
    expect(compared(card(2, 'Console errors')).rows.map((row) => row.label)).toEqual(['Console errors']);
  });

  it('keeps a result in a unit even under the same name', () => {
    expect(compared(card(2, 'Reads after reconnect', 's')).rows.map((row) => row.label)).toEqual(['Reads after reconnect']);
  });

  it('keeps a result measured over several takes even when its medians match', () => {
    expect(compared(takes(5)).rows.map((row) => row.label)).toEqual(['Short drop']);
  });
});

const quiet = (main: GlanceSide['data']['requests'], pr: GlanceSide['data']['requests']) => {
  const model = glanceModel([side('main', main), side('pr', pr, v1(reads, failures))]);
  return { quiet: model.quiet.map((row) => [row.label, row.count, row.early]), loud: model.rows.map((row) => row.label) };
};

describe('failures in a comparison', () => {
  it('become one quiet line when every recording has the same ones before the compared part', () => {
    expect(quiet(MAIN, PR)).toEqual({ quiet: [['Failed requests', 1, true]], loud: [] });
  });

  it('stay a number when only the candidate has one', () => {
    expect(
      quiet(
        MAIN.filter((row) => !row.failed),
        PR,
      ).loud,
    ).toEqual(['Failed requests']);
  });

  it('stay a number when the candidate has more', () => {
    expect(quiet(MAIN, [...PR, failed(950)]).loud).toEqual(['Failed requests']);
  });

  it('stay a number when the recordings failed on different requests', () => {
    expect(quiet(MAIN, [get(500), failed(900, 'https://shop.test/api/cart'), get(9000), get(9050)]).loud).toEqual(['Failed requests']);
  });

  it('stay a number when one falls inside the compared part', () => {
    const late = (rows: typeof MAIN) => rows.map((row) => (row.failed ? { ...row, at: 5000 } : row));
    expect(quiet(late(MAIN), late(PR)).loud).toEqual(['Failed requests']);
  });

  const elsewhere = [get(500), failed(900, 'https://shop.test/api/cart')];

  it('stay a number when no spec names them and the recordings failed on different requests', () => {
    const model = glanceModel([side('main', MAIN), side('pr', elsewhere)]);
    expect([model.quiet, model.rows.map((row) => row.label)]).toEqual([[], expect.arrayContaining(['Failed request'])]);
  });

  it('stay a number when a layout counts them and the recordings failed on different requests', () => {
    const layout: OverviewSpec = {
      version: 2,
      layout: 'review',
      slots: {
        changes: { id: 'changes', metrics: [{ id: 'failed', label: 'Failed', query: { series: 'network.failed' }, good: 'zero' }] },
      },
    };
    const model = glanceModel([side('main', MAIN, layout), side('pr', elsewhere, layout)]);
    expect([model.quiet, model.rows.map((row) => row.label)]).toEqual([[], ['Failed']]);
  });

  it('stay a number for a recording on its own', () => {
    const model = glanceModel([side('pr', PR, v1(reads, failures))]);
    expect([model.quiet, model.rows.map((row) => row.label)]).toEqual([[], ['Failed requests']]);
  });
});

describe('a recording on the hero axis', () => {
  const times = [9000, 9050, 9100, 15_000];
  const marks = bursts(times, burstGap(20_000));
  const at = (now: number) => {
    const state = laneState({ times, from: 4000 }, marks, now);
    return [state.count, state.phase];
  };

  it('draws requests that land together as one mark', () => {
    expect(marks.map((mark) => [mark.from, mark.to, mark.count])).toEqual([
      [9000, 9100, 3],
      [15_000, 15_000, 1],
    ]);
  });

  it('has counted nothing before its counting starts', () => {
    expect(at(2000)).toEqual([0, 'before']);
  });

  it('waits, still at zero, until the playhead reaches the first mark', () => {
    expect(at(8999)).toEqual([0, 'waiting']);
  });

  it('counts a mark one request at a time while the playhead crosses it', () => {
    expect([at(9000), at(9050)]).toEqual([
      [1, 'landing'],
      [2, 'landing'],
    ]);
  });

  it('waits again between marks with what it has so far', () => {
    expect(at(12_000)).toEqual([3, 'waiting']);
  });

  it('is done only once every counted request is behind the playhead', () => {
    expect(at(15_000)).toEqual([4, 'done']);
  });

  it('fills a mark by the requests already reached, never past its own count', () => {
    const first = marks[0] ?? { from: 0, to: 0, count: 0 };
    expect([8000, 9050, 19_000].map((now) => reachedIn({ times }, first, now))).toEqual([0, 2, 3]);
  });

  it('says it has nothing to count when the recording has no such request', () => {
    expect(laneState({ times: [], from: 4000 }, [], 9000).phase).toBe('none');
  });
});

describe('fitting the hero into the panel', () => {
  const panel = { width: 1200, height: 420, sides: 2, metrics: 2, live: 0, steps: 4, context: false };

  it('takes its height from the lists under it without scrolling', () => {
    expect(planFit({ ...panel, hero: 116 })).toMatchObject({ scrolls: false, metrics: 2, steps: 4 });
  });

  it('scrolls when the panel cannot hold the hero and one row of each list', () => {
    expect(planFit({ ...panel, height: 200, hero: 116 }).scrolls).toBe(true);
  });
});
