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

function render(failures: readonly number[]) {
  const sides = failures.map((failed, index) => side(index, failed));
  const { verdicts } = glanceModel(sides);
  return renderToStaticMarkup(<Answer verdicts={verdicts} sides={sides} onDetails={vi.fn<() => void>()} />);
}

const summaryOf = (html: string) => /data-testid="glance-summary">([^<]*)</.exec(html)?.[1];

describe('the answer row of many compared recordings', () => {
  it('says exact counts in one summary instead of a pill per recording', () => {
    const html = render([0, 0, 0, 1, 2, 1, 2, 1, 2]);
    expect(summaryOf(html)).toBe('3 passed, 6 with failures');
    expect(html).not.toContain('glance-other-result');
  });

  it('says a single failure in the singular', () => {
    expect(summaryOf(render([0, 0, 0, 1]))).toBe('3 passed, 1 with a failure');
  });

  it('lists each recording and its result for a hover and for screen readers', () => {
    const html = render([0, 0, 0, 2]);
    expect(html).toContain('title="Run 0: Pass\nRun 1: Pass\nRun 2: Pass\nRun 3: 2 failed requests"');
    expect(html).toContain('. Run 0: Pass. Run 1: Pass. Run 2: Pass. Run 3: 2 failed requests');
  });

  it('keeps one pill per recording for up to three recordings', () => {
    const html = render([0, 1, 2]);
    expect(html.match(/data-testid="glance-other-result"/g)).toHaveLength(2);
    expect(html).not.toContain('glance-summary');
  });

  it('adds no summary when every recording gave the same answer', () => {
    expect(render([0, 0, 0, 0, 0])).not.toContain('glance-summary');
  });
});
