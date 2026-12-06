import { describe, expect, it } from 'vitest';

import { errorSentence, shipVerdict, verdictHeadline } from '../src/client/suite/verdict-words.ts';

const runs = (...statuses: string[]) => statuses.map((status) => ({ status })) as Parameters<typeof verdictHeadline>[0];

describe('verdictHeadline', () => {
  it('counts the runs behind each verdict, the same words the home row uses', () => {
    expect([
      verdictHeadline(runs(), 'Waiting'),
      verdictHeadline(runs('passed', 'failed', 'passed', 'running'), 'Failed'),
      verdictHeadline(runs('passed', 'running'), 'Running'),
      verdictHeadline(runs('passed', 'partial', 'cancelled'), 'Partial'),
      verdictHeadline(runs('passed', 'passed'), 'Complete'),
      verdictHeadline(runs('passed'), 'Complete'),
    ]).toEqual(['No runs yet', '1 of 4 failed', '1 of 2 running', '2 of 3 unfinished', 'All 2 passed', 'Passed']);
  });
});

describe('shipVerdict', () => {
  it('answers "can we ship?" for every verdict', () => {
    expect([
      shipVerdict(runs(), 'Waiting'),
      shipVerdict(runs('failed', 'passed'), 'Failed'),
      shipVerdict(runs('failed', 'failed', 'passed'), 'Failed'),
      shipVerdict(runs('running', 'passed'), 'Running'),
      shipVerdict(runs('partial', 'passed'), 'Partial'),
      shipVerdict(runs('passed', 'passed'), 'Complete'),
      shipVerdict(runs('passed'), 'Complete'),
    ]).toEqual([
      'Nothing to check yet.',
      'Not ready to ship. Fix the failed run first.',
      'Not ready to ship. Fix the 2 runs that failed first.',
      'Too early to say. 1 run still going.',
      "Not sure yet. 1 run didn't finish.",
      'Ready to ship. Every run passed.',
      'Ready to ship. The run passed.',
    ]);
  });
});

describe('errorSentence', () => {
  it('turns a failed request into the service and its status', () => {
    expect(errorSentence({ kind: 'request', message: 'POST https://shop.example/api/coupons/SPRING10 422' })).toBe(
      'A request to the coupon service got a 422.',
    );
  });

  it('says when a request got no answer', () => {
    expect(errorSentence({ kind: 'request', message: 'POST https://reports.example/v1/exports Network Error' })).toBe(
      'A request to the export service got no answer.',
    );
  });

  it('quotes a console error once, ending in one full stop', () => {
    expect(errorSentence({ kind: 'console', message: 'Coupon service answered 404.' })).toBe(
      'The page logged an error: Coupon service answered 404.',
    );
  });

  it('falls back to the raw message, and covers a run with no error', () => {
    expect([errorSentence({ kind: 'request', message: 'socket hang up' }), errorSentence(undefined)]).toEqual([
      'A request failed: socket hang up',
      'Failed without a recorded error.',
    ]);
  });
});
