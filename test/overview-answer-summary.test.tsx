import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { Answer } from '../src/client/viewer/overview/glance/Answer.tsx';
import type { GlanceSide } from '../src/client/viewer/overview/glance/content.ts';
import { glanceModel } from '../src/client/viewer/overview/glance/model.ts';

function side(index: number, failed: number): GlanceSide {
  return {
    id: `run-${index}`,
    name: `Run ${index}`,
    colour: (index % 9) + 1,
    baseline: false,
    focused: index === 0,
    duration: 10_000,
    facts: [],
    data: {
      steps: [],
      requests: Array.from({ length: failed }, (_, at) => ({ at, method: 'GET', url: `https://shop.test/broken-${at}`, failed: true })),
      console: [],
    },
  };
}

function withErrors(index: number, errors: number): GlanceSide {
  const quiet = side(index, 0);
  const console = Array.from({ length: errors }, (_, at) => ({ at, level: 'error', message: 'boom' }));
  return { ...quiet, data: { ...quiet.data, console } };
}

function render(failures: readonly number[]) {
  const sides = failures.map((failed, index) => side(index, failed));
  const { verdicts } = glanceModel(sides);
  return renderToStaticMarkup(<Answer verdicts={verdicts} sides={sides} onDetails={vi.fn<() => void>()} />);
}

const headlineOf = (html: string) => /<h2 class="gl-title"[^>]*>([^<]*)</.exec(html)?.[1];
const pillOf = (html: string) => /<span class="gl-pill">([^<]*)</.exec(html)?.[1];

describe('the answer row of many compared recordings', () => {
  it('says what passed everywhere in the headline', () => {
    const html = render([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(pillOf(html)).toBe('Pass');
    expect(headlineOf(html)).toBe('No failed requests or console errors in 9 replays');
  });

  it('counts the replays with failures in the headline when the results differ, not the one on show', () => {
    const html = render([0, 0, 0, 1, 2, 1, 2, 1, 2]);
    expect(pillOf(html)).toBe('Mixed');
    expect(html).toContain('data-tone="mixed"');
    expect(headlineOf(html)).toBe('6 of 9 replays have failed requests');
    expect(html).not.toContain('No failed requests');
    expect(html).not.toContain('glance-summary');
    expect(html).not.toContain('glance-other-result');
  });

  it('says a single failure in the singular', () => {
    expect(headlineOf(render([0, 0, 0, 1]))).toBe('1 of 4 replays has failed requests');
  });

  it('says every replay when all of them fail, even by different counts', () => {
    const html = render([1, 2, 1, 2, 1, 2, 1, 2, 1]);
    expect(pillOf(html)).toBe('Fail');
    expect(headlineOf(html)).toBe('All 9 replays have failed requests');
  });

  it('names console errors when that is what failed', () => {
    const sides = [0, 0, 0, 1].map((failed, index) => withErrors(index, failed));
    const { verdicts } = glanceModel(sides);
    const html = renderToStaticMarkup(<Answer verdicts={verdicts} sides={sides} onDetails={vi.fn<() => void>()} />);
    expect(headlineOf(html)).toBe('1 of 4 replays has console errors');
  });

  it('lists each recording and its result for a hover and for screen readers', () => {
    const html = render([0, 0, 0, 2]);
    expect(html).toContain('title="Run 0: Pass\nRun 1: Pass\nRun 2: Pass\nRun 3: 2 failed requests"');
    expect(html).toContain('. Run 0: Pass. Run 1: Pass. Run 2: Pass. Run 3: 2 failed requests');
  });

  it("keeps one pill per recording and the shown recording's headline for up to three recordings", () => {
    const html = render([0, 1, 2]);
    expect(html.match(/data-testid="glance-other-result"/g)).toHaveLength(2);
    expect(pillOf(html)).toBe('Pass');
    expect(headlineOf(html)).toBe('No failed requests or console errors');
  });
});
