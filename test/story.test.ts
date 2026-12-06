import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createDemoSeed } from '../scripts/demo-seed.mjs';
import { collectErrors } from '../src/client/issues.ts';
import { bugReport } from '../src/client/viewer/story/bug-report.ts';
import { findCause } from '../src/client/viewer/story/cause.ts';
import { chapters, pageName } from '../src/client/viewer/story/chapters.ts';
import { failureLanding } from '../src/client/viewer/story/first-failure.ts';
import { gerund, narrate, pastTense } from '../src/client/viewer/story/narrate.ts';
import type { ReplayBundle } from '../src/shared/replay.ts';

const shop = JSON.parse(await readFile(join(import.meta.dirname, '../sample/demo-shop.json'), 'utf8')) as ReplayBundle;
const { replays } = createDemoSeed() as { replays: ReplayBundle[] };
const seed = (id: string) => replays.find((replay) => replay.meta.id === id)!;
const TYPED = /\*{3,}|@example/;

describe('failureLanding', () => {
  it('opens a failed run 1.5 s before its first failure', () => {
    expect(failureLanding(collectErrors(shop))?.at).toBe(7174 - 1500);
  });

  it('opens at the start when the first failure is in the first two seconds', () => {
    expect(failureLanding([{ at: 1800, kind: 'console', label: 'x' }])?.at).toBe(0);
  });

  it('has no landing for a run that did not fail', () => {
    expect(failureLanding([])).toBeUndefined();
  });
});

describe('chapters', () => {
  it('starts a chapter each time the page path changes', () => {
    expect(chapters(shop).map(({ name, start }) => [name, start])).toEqual([
      ['Home', 0],
      ['Checkout', 4559],
    ]);
  });

  it('names pages from their last meaningful path segment', () => {
    expect(['/', '/checkout.html', '/settings/team-members', '/orders/42', '/index.html'].map(pageName)).toEqual([
      'Home',
      'Checkout',
      'Team members',
      'Orders',
      'Home',
    ]);
  });
});

describe('findCause', () => {
  it('ties the coupon failure to the Apply click and the request it sent', () => {
    const cause = findCause(shop, collectErrors(shop)[0]!);
    expect([cause.certainty, cause.step?.value.selector, cause.request?.id, cause.console?.message]).toEqual([
      'sure',
      '#apply',
      'request-8',
      'Coupon service answered 404',
    ]);
  });

  it('is only probable when the step before sent no failed request', () => {
    const console = { ...shop, network: [] };
    expect(findCause(console, collectErrors(console)[0]!).certainty).toBe('probable');
  });

  it('names no step when none came in the two seconds before', () => {
    const late = {
      ...shop,
      network: [],
      console: [{ at: 8500 + 2600, level: 'error' as const, message: 'boom' }],
      steps: shop.steps.slice(0, 17),
    };
    expect(findCause(late, collectErrors(late)[0]!)).toMatchObject({ certainty: 'unknown' });
  });
});

describe('narrate', () => {
  it('heads the coupon run with the page and the step that broke it', () => {
    expect(narrate(shop, collectErrors(shop)).headline).toBe('Checkout failed after applying the coupon.');
  });

  it('says "probably" when nothing ties the step to the failure', () => {
    const console = { ...shop, network: [] };
    expect(narrate(console, collectErrors(console)).headline).toBe('Checkout probably failed after applying the coupon.');
  });

  it('drops waits and flags the failing beat', () => {
    const story = narrate(shop, collectErrors(shop));
    expect(story.beats.map((beat) => beat.text)).toEqual([
      'Opened 127.0.0.1',
      'Scrolled the product grid',
      'Added the tea to the cart',
      'Added the mug to the cart',
      'Opened the cart',
      'Entered an email address',
      'Typed a coupon code',
      'Applied the coupon, then GET /api/coupons/SPRING10 answered 404 Not Found',
      'Placed the order',
    ]);
    expect(story.beats.filter((beat) => beat.failing).map((beat) => beat.step)).toEqual([14]);
  });

  it('marks the first beat on each page with its chapter', () => {
    expect(narrate(shop, collectErrors(shop)).beats.flatMap((beat) => (beat.chapter ? [beat.chapter] : []))).toEqual(['Home', 'Checkout']);
  });

  it('notes an idle end', () => {
    expect(narrate({ ...shop, meta: { ...shop.meta, duration: 12_000 } }, collectErrors(shop)).tail).toBe(
      'Nothing happened for the last 3 s',
    );
  });

  it('reads a passing run as nothing failed', () => {
    const story = narrate(seed('demo-seed-dashboard-search'), []);
    expect([story.failed, story.headline, story.beats.some((beat) => beat.failing)]).toEqual([false, 'Nothing failed in this run.', false]);
  });

  it.each(replays.map((replay) => [replay.meta.id, replay] as const))('never prints a typed value for %s', (_id, replay) => {
    const story = narrate(replay, collectErrors(replay));
    expect([story.headline, ...story.beats.map((beat) => beat.text)].join('\n')).not.toMatch(TYPED);
  });

  it('turns step labels into past and -ing forms', () => {
    expect([pastTense('Fill the form'), gerund('Clicked “Apply”'), gerund('Coupon form')]).toEqual([
      'Filled in the form',
      'clicking “Apply”',
      '“Coupon form”',
    ]);
  });
});

describe('bugReport', () => {
  it('writes the headline, link, steps up to the failure and what failed', () => {
    const report = bugReport(shop, narrate(shop, collectErrors(shop)), 'https://replays.test/r/demo#t=5674');
    expect(report).toContain('Checkout failed after applying the coupon.');
    expect(report).toContain('Replay: https://replays.test/r/demo#t=5674');
    expect(report).toContain('8. Apply the coupon');
    expect(report).not.toContain('Place the order');
    expect(report).toContain('- Request: `GET /api/coupons/SPRING10` answered 404 Not Found');
    expect(report).toContain('- Console: `Coupon service answered 404`');
    expect(report).toContain('- Target: `#apply`');
  });
});
