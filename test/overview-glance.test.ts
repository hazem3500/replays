import { describe, expect, it } from 'vitest';

import type { GlanceSide } from '../src/client/viewer/overview/glance/content.ts';
import { type MeasuredRows, planFit, rowsKey, tallestRows, windowStart } from '../src/client/viewer/overview/glance/fit.ts';
import { liveValue } from '../src/client/viewer/overview/glance/metrics.ts';
import { glanceModel } from '../src/client/viewer/overview/glance/model.ts';
import { collapsedTime, memberFor, stepOwner, stepProgress } from '../src/client/viewer/overview/glance/steps.ts';
import type { OverviewBlock, OverviewSpec } from '../src/shared/overview.ts';

const step = (at: number, label: string) => ({ at, kind: 'click' as const, label });
const request = (at: number, url: string, failed = false) => ({ at, method: 'GET', url, failed });
const v1 = (...blocks: OverviewBlock[]): OverviewSpec => ({ version: 1, blocks });
const fact = (key: string, value: string) => ({ key, label: key, value });

function side(id: string, over: Partial<GlanceSide> = {}): GlanceSide {
  return {
    id,
    name: id,
    colour: 1,
    baseline: false,
    focused: false,
    duration: 10_000,
    facts: [],
    data: {
      steps: [step(1000, 'Open the cart'), step(4000, 'Apply coupon')],
      requests: [request(500, 'https://shop.test/cart'), request(4200, 'https://shop.test/coupons', id === 'main')],
      console: [],
    },
    ...over,
  };
}

const pass = { type: 'verdict', result: 'pass', title: 'Works' } as const;
const fail = { type: 'verdict', result: 'fail', title: 'Coupon is rejected' } as const;
const titles = (sides: GlanceSide[]) => glanceModel(sides).steps.map((row) => row.title);

describe('the answer of a compared overview', () => {
  it('leads with the change under review, not with the baseline that passed', () => {
    const { verdicts } = glanceModel([
      side('main', {
        baseline: true,
        focused: true,
        spec: v1({ ...pass, title: 'Old flow works' }),
      }),
      side('pr', { spec: v1({ ...pass, title: 'New flow works' }) }),
    ]);
    expect(verdicts.lead.title).toBe('New flow works');
    expect(verdicts.others).toEqual([]);
  });

  it('keeps a failed baseline beside the answer', () => {
    const { verdicts } = glanceModel([side('main', { baseline: true, spec: v1(fail) }), side('pr', { spec: v1(pass) })]);
    expect(verdicts.lead.title).toBe('Works');
    expect(verdicts.others.map((verdict) => [verdict.sides, verdict.result])).toEqual([[['main'], 'fail']]);
  });

  it('leads with the recording on show when no baseline is declared', () => {
    const { verdicts } = glanceModel([side('a', { spec: v1(pass) }), side('b', { focused: true, spec: v1(fail) })]);
    expect(verdicts.lead.sides).toEqual(['b']);
    expect(verdicts.others.map((verdict) => verdict.sides)).toEqual([['a']]);
  });

  it('says one answer once when every recording wrote the same one', () => {
    const { verdicts } = glanceModel([side('a', { spec: v1(pass) }), side('b', { spec: v1(pass) }), side('c', { spec: v1(pass) })]);
    expect(verdicts.lead.sides).toEqual(['a', 'b', 'c']);
    expect(verdicts.others).toEqual([]);
  });

  it('surfaces the counted failures of a recording that wrote nothing', () => {
    const { verdicts } = glanceModel([side('main'), side('pr', { spec: v1(pass) })]);
    expect(verdicts.lead.sides).toEqual(['pr']);
    expect(verdicts.others.map((verdict) => [verdict.sides, verdict.source, verdict.result])).toEqual([[['main'], 'facts', 'fail']]);
  });
});

describe('the numbers of a compared overview', () => {
  const stat = { type: 'stat', label: 'Requests', count: 'network:*' } as const;

  it('counts one written stat on every recording, each from its own rows', () => {
    const [row] = glanceModel([side('main'), side('pr', { spec: v1(stat) })]).metrics;
    expect(row?.live).toBe(true);
    expect(row?.cells.map((cell) => [cell.side, cell.final])).toEqual([
      ['main', 2],
      ['pr', 2],
    ]);
  });

  it('follows each recording on its own clock', () => {
    const [row] = glanceModel([side('pr', { spec: v1(stat) })]).metrics;
    const live = row?.cells[0]?.live;
    expect(live && [liveValue(live, 0), liveValue(live, 1000), liveValue(live, 9000)]).toEqual([0, 1, 2]);
  });

  it('keeps a written total that nothing can count as a final result', () => {
    const scorecard = {
      type: 'scorecard' as const,
      baselineLabel: 'main',
      candidateLabel: 'pr',
      rows: [{ label: 'Total', baseline: 10, candidate: 8 }],
    };
    const rows = glanceModel([side('main'), side('pr', { spec: v1(stat, scorecard) })]).metrics;
    expect(rows.map((row) => [row.label, row.live])).toEqual([
      ['Requests', true],
      ['Total', false],
    ]);
    expect(rows[1]?.cells.map((cell) => [cell.side, cell.text])).toEqual([
      ['main', '10'],
      ['pr', '8'],
    ]);
  });

  it('leaves the author’s own side names on a result it cannot tie to a recording', () => {
    const scorecard = {
      type: 'scorecard' as const,
      baselineLabel: 'Monday',
      candidateLabel: 'Tuesday',
      rows: [{ label: 'Total', baseline: 10, candidate: 8 }],
    };
    const row = glanceModel([side('main'), side('pr', { spec: v1(scorecard) })]).metrics.find((item) => item.label === 'Total');
    expect(row?.cells.map((cell) => [cell.side, cell.label])).toEqual([
      [undefined, 'Monday'],
      [undefined, 'Tuesday'],
    ]);
  });
});

const look = (title: string, at: number, extra: object = {}) => ({
  title,
  at,
  tab: 'network' as const,
  ...extra,
});

const guide = (...steps: Array<ReturnType<typeof look>>) => v1({ type: 'guide', steps });

const sidesOf = (row: { members: ReadonlyArray<{ side: string }> }) => row.members.map((member) => member.side);

describe('the one list of places to look', () => {
  it('merges a step both recordings wrote and keeps each one’s own time', () => {
    const { steps } = glanceModel([
      side('main', { spec: guide(look('Coupon request', 15_900)) }),
      side('pr', { spec: guide(look('Coupon request', 15_200)) }),
    ]);
    expect(steps).toHaveLength(1);
    expect(steps[0] && [memberFor(steps[0], 'main')?.at, memberFor(steps[0], 'pr')?.at]).toEqual([15_900, 15_200]);
  });

  it('keeps a step only one recording wrote on its own row', () => {
    const model = glanceModel([
      side('main', { spec: guide(look('Coupon request', 4000), look('Warning', 5000)) }),
      side('pr', { spec: guide(look('Coupon request', 3000)) }),
    ]);
    expect(model.steps.map((row) => [row.title, sidesOf(row)])).toEqual([
      ['Coupon request', ['main', 'pr']],
      ['Warning', ['main']],
    ]);
    expect(stepOwner(model)).toBeUndefined();
  });

  it('does not merge steps whose titles only look alike', () => {
    expect(
      titles([side('main', { spec: guide(look('Coupon request', 4000)) }), side('pr', { spec: guide(look('Coupon requests', 4000)) })]),
    ).toEqual(['Coupon request', 'Coupon requests']);
  });

  it('does not merge same-titled steps that open different places', () => {
    const rows = glanceModel([
      side('main', { spec: guide(look('Coupon request', 4000, { filter: 'coupons' })) }),
      side('pr', { spec: guide(look('Coupon request', 4000, { filter: 'orders' })) }),
    ]).steps;
    expect(rows.map(sidesOf)).toEqual([['main'], ['pr']]);
  });

  it('does not guess which twin a repeated step pairs with', () => {
    const rows = glanceModel([
      side('main', { spec: guide(look('Retry', 1000), look('Retry', 2000)) }),
      side('pr', { spec: guide(look('Retry', 1500)) }),
    ]).steps;
    expect(rows.every((row) => row.members.length === 1)).toBe(true);
    expect(rows).toHaveLength(3);
  });

  it('names the one recording that wrote the steps and finds its recorded step in the others', () => {
    const model = glanceModel([
      side('main'),
      side('pr', {
        spec: v1({ type: 'guide', steps: [{ title: 'Apply', tab: 'network', step: 1 }] }),
      }),
    ]);
    expect(stepOwner(model)?.id).toBe('pr');
    expect(model.steps[0]?.members.map((member) => [member.side, member.at])).toEqual([
      ['pr', 4000],
      ['main', 4000],
    ]);
  });

  it('adds nothing from a recording without a spec once another wrote steps', () => {
    expect(titles([side('main'), side('pr', { spec: guide(look('Coupon request', 4000)) })])).toEqual(['Coupon request']);
  });

  it('shows the focused recording’s time and a count when the recordings reach a row at different moments', () => {
    const sides = [
      side('main', { spec: guide(look('Coupon request', 4000)) }),
      side('pr', { focused: true, spec: guide(look('Coupon request', 3000)) }),
      side('late', { spec: guide(look('Coupon request', 5000)) }),
    ];
    const row = glanceModel(sides).steps[0];
    expect(row && collapsedTime(row, sides)).toMatchObject({ at: 3000, count: 3, differs: true, side: { id: 'pr' } });
  });

  it('shows one plain time when every recording reaches a row at the same moment', () => {
    const sides = [side('main', { spec: guide(look('Coupon request', 4000)) }), side('pr', { spec: guide(look('Coupon request', 4000)) })];
    const row = glanceModel(sides).steps[0];
    expect(row && collapsedTime(row, sides)).toMatchObject({ at: 4000, differs: false, side: { id: 'main' } });
  });
});

describe('the context of a compared overview', () => {
  it('says shared facts once and lists only what differs per recording', () => {
    const { context } = glanceModel([
      side('main', { facts: [fact('app', 'Shop'), fact('version', '1.0')] }),
      side('pr', { facts: [fact('app', 'Shop'), fact('version', '1.1'), fact('page', '/cart')] }),
    ]);
    expect(context.shared.map((item) => item.key)).toEqual(['app']);
    expect(context.differing.map((item) => [item.key, item.values])).toEqual([
      ['version', ['1.0', '1.1']],
      ['page', [undefined, '/cart']],
    ]);
  });
});

/** Row heights as the page measures them when only the fourth number wraps to a taller row. */
const onlyLastWraps = (shown: number) => ({ metric: shown >= 4 ? 41 : 30, head: 26 });

describe('fitting the overview to its panel', () => {
  const input = {
    width: 1184,
    height: 342,
    sides: 2,
    metrics: 4,
    live: 3,
    steps: 3,
    context: true,
  };

  it('shows everything at the default panel size', () => {
    expect(planFit(input)).toEqual({
      scrolls: false,
      columns: 2,
      metrics: 4,
      steps: 3,
      context: true,
    });
  });

  it('folds the context line away before it drops any row', () => {
    const fit = planFit({ ...input, height: 240 });
    expect([fit.scrolls, fit.context, fit.metrics]).toEqual([false, false, 4]);
  });

  it('keeps the context line when long lists would not fit without it either', () => {
    const fit = planFit({ ...input, steps: 30 });
    expect([fit.context, fit.metrics, fit.steps < 30]).toEqual([true, 4, true]);
  });

  it('keeps fewer rows in a short panel and never claims more than it has', () => {
    const fit = planFit({ ...input, height: 150, metrics: 12, steps: 30 });
    expect(fit.scrolls).toBe(false);
    expect(fit.metrics).toBeGreaterThan(0);
    expect(fit.metrics).toBeLessThan(12);
    expect(fit.steps).toBeLessThan(30);
  });

  it('plans fewer numbers when they wrap into taller rows to fit narrow columns', () => {
    const many = { ...input, sides: 3, metrics: 7, live: 7 };
    const fit = planFit({ ...many, measured: { metric: 41, head: 26 } });
    expect(planFit(many).metrics).toBe(7);
    expect(fit.metrics).toBeLessThan(7);
    expect(26 + fit.metrics * 41 + 24).toBeLessThanOrEqual(input.height - 60);
  });

  it('settles when the one tall row is the last one and dropping it would make the rest short again', () => {
    const short = { ...input, height: 240 };
    let seen: MeasuredRows | undefined;
    const plans: number[] = [];
    for (let round = 0; round < 6; round += 1) {
      const { metrics } = planFit({ ...short, measured: seen?.rows });
      plans.push(metrics);
      const next = tallestRows(seen, 'panel', onlyLastWraps(metrics));
      if (next === seen) break;
      seen = next;
    }
    expect(plans).toEqual([4, 3]);
  });

  it('scrolls on a phone instead of squeezing', () => {
    expect(planFit({ ...input, width: 390 })).toMatchObject({
      scrolls: true,
      metrics: 4,
      steps: 3,
    });
  });

  it('stacks the lists when four recordings leave no room for two columns', () => {
    expect(planFit({ ...input, width: 1000, sides: 4 }).columns).toBe(1);
  });

  it('turns the step window a page at a time so rows do not slide while playing', () => {
    expect([0, 3, 4, 7, 9].map((current) => windowStart(10, 4, current))).toEqual([0, 0, 4, 4, 6]);
  });
});

const clocks = (times: Record<string, number>, ruler: Record<string, (time: number) => number> = {}) =>
  new Map(Object.entries(times).map(([id, now]) => [id, { now, shared: ruler[id] ?? ((time: number) => time) }]));

describe('the step being played', () => {
  it('is the row reached most recently when the list is not in time order', () => {
    const { steps } = glanceModel([side('main', { spec: guide(look('Late', 9000), look('Early', 2000), look('Middle', 5000)) })]);
    expect(stepProgress(steps, clocks({ main: 6000 }))).toEqual({ current: 2, reached: [false, true, true] });
  });

  it('is no row before any recording reaches its first step', () => {
    const { steps } = glanceModel([side('main', { spec: guide(look('First', 2000)) })]);
    expect(stepProgress(steps, clocks({ main: 500 }))).toEqual({ current: -1, reached: [false] });
  });

  it('stays on the step one recording is at while the other waits for it', () => {
    const { steps } = glanceModel([
      side('main', { spec: guide(look('Log in', 1000), look('Check out', 3000)) }),
      side('pr', { spec: guide(look('Log in', 1000), look('Retry payment', 4000), look('Check out', 8000)) }),
    ]);
    // why: main waits at 3s for pr to reach Check out, so its own clock stops and its Check out sits at the shared 8s.
    const ruler = { main: (time: number) => (time <= 1000 ? time : time + 5000) };
    const names = steps.map((row) => row.title);
    const at = (shared: number) => names[stepProgress(steps, clocks({ main: shared, pr: shared }, ruler)).current];
    expect([at(2000), at(4000), at(7000), at(8000)]).toEqual(['Log in', 'Retry payment', 'Retry payment', 'Check out']);
  });

  it('stays on the step of the recording still playing after the other has ended', () => {
    const { steps } = glanceModel([side('main', { spec: guide(look('Early', 2000)) }), side('pr', { spec: guide(look('Late', 9000)) })]);
    const names = steps.map((row) => row.title);
    const at = (shared: number) => names[stepProgress(steps, clocks({ main: shared, pr: shared })).current];
    expect([at(3000), at(9000), at(10500)]).toEqual(['Early', 'Late', 'Late']);
  });
});

describe('measuring the number rows', () => {
  it('measures again when a recording is removed, so rows that fit again come back', () => {
    const short = { width: 1184, height: 240, sides: 3, metrics: 4, live: 3, steps: 3, context: true };
    const three = [
      { id: 'a', name: 'main' },
      { id: 'b', name: 'beta' },
      { id: 'c', name: 'gamma' },
    ];
    const numbers = ['requests', 'failed', 'errors', 'console'].map((id) => ({
      id,
      label: id,
      live: true,
      cells: three.map((recording) => ({ key: recording.id, side: recording.id, text: '1,147' })),
    }));
    const before = tallestRows(undefined, rowsKey(1184, three, numbers), { metric: 41, head: 26 });
    const after = tallestRows(before, rowsKey(1184, three.slice(0, 2), numbers), { metric: 30, head: 26 });
    expect(planFit({ ...short, measured: before.rows }).metrics).toBe(3);
    expect(planFit({ ...short, measured: after.rows }).metrics).toBe(4);
  });
});

const clean = (id: string) =>
  side(id, { data: { steps: [step(1000, 'Open the cart')], requests: [request(500, 'https://shop.test/cart')], console: [] } });
const labels = (sides: GlanceSide[]) => glanceModel(sides).metrics.map((row) => row.label);

describe('the numbers of a compared overview when no author named one', () => {
  const favicon = { at: 100, method: 'GET', url: 'https://shop.test/favicon.ico', failed: true, status: 404 };

  it('shows no counter when nothing relevant failed', () => {
    expect(labels([clean('a'), clean('b'), clean('c')])).toEqual([]);
  });

  it('shows no counter and no place to look when the only failure is a missing favicon', () => {
    const withFavicon = side('b', { data: { ...clean('b').data, requests: [favicon, request(500, 'https://shop.test/cart')] } });
    const model = glanceModel([clean('a'), withFavicon]);
    expect(model.metrics).toEqual([]);
    expect(model.steps.map((row) => row.title)).toEqual(['Open the cart']);
    expect(model.verdicts.lead.result).toBe('pass');
  });

  it('shows one Failed requests row, not a singular and a plural one, when the recordings fail different numbers of times', () => {
    const one = side('b', { data: { ...clean('b').data, requests: [request(300, 'https://shop.test/api', true)] } });
    const two = side('c', {
      data: { ...clean('c').data, requests: [request(300, 'https://shop.test/api', true), request(400, 'https://shop.test/b', true)] },
    });
    const model = glanceModel([clean('a'), one, two]);
    expect(model.metrics.map((row) => row.label)).toEqual(['Failed requests']);
    expect(model.metrics[0]?.cells.map((cell) => [cell.side, cell.final])).toEqual([
      ['a', 0],
      ['b', 1],
      ['c', 2],
    ]);
  });

  it('counts console errors only for a comparison where one recorded an error', () => {
    const broken = side('b', { data: { ...clean('b').data, console: [{ at: 700, level: 'error', message: 'Boom' }] } });
    expect(labels([clean('a'), broken])).toEqual(['Console errors']);
  });

  it('leaves the author’s own counters alone', () => {
    const spec = v1({ type: 'stat', label: 'Requests', count: 'network:*' });
    expect(labels([clean('a'), side('b', { spec })])).toEqual(['Requests']);
  });
});
