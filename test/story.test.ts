import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createDemoSeed } from '../scripts/demo-seed.mjs';
import { collectErrors } from '../src/client/issues.ts';
import { bugReport } from '../src/client/viewer/story/bug-report.ts';
import { findCause } from '../src/client/viewer/story/cause.ts';
import { chapters, pageName } from '../src/client/viewer/story/chapters.ts';
import { failureLanding } from '../src/client/viewer/story/first-failure.ts';
import { gerund, narrate, pastTense, serviceName, subjectOf } from '../src/client/viewer/story/narrate.ts';
import { leadIn, listOf, narrative, outline } from '../src/client/viewer/story/outline.ts';
import type { ReplayBundle } from '../src/shared/replay.ts';

const sample = async (name: string) =>
  JSON.parse(await readFile(join(import.meta.dirname, `../sample/${name}.json`), 'utf8')) as ReplayBundle;
const shop = await sample('demo-shop');
const human = await sample('human-demo');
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
  it('heads the coupon run with the page, the control and what the server said', () => {
    expect(narrate(shop, collectErrors(shop)).headline).toBe('Checkout failed when Apply got a 404 from the coupon service.');
  });

  it('dates the failing beat at the failure, the same moment the eyebrow and the copied link use', () => {
    const story = narrate(shop, collectErrors(shop));
    expect([story.cause?.failure.at, story.beats.find((beat) => beat.failing)?.at]).toEqual([7174, 7174]);
  });

  it('says "probably" when nothing ties the step to the failure', () => {
    const console = { ...shop, network: [] };
    expect(narrate(console, collectErrors(console)).headline).toBe('Checkout probably failed after applying the coupon.');
  });

  it('drops waits and flags the failing beat', () => {
    const story = narrate(shop, collectErrors(shop));
    expect(story.beats.map((beat) => beat.text)).toEqual([
      'Opened Home',
      'Scrolled the product grid',
      'Added the tea to the cart',
      'Added the mug to the cart',
      'Opened the cart',
      'Entered an email address',
      'Typed a coupon code',
      'Applied the coupon, but the coupon service turned it down',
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
    expect(report).toContain('Checkout failed when Apply got a 404 from the coupon service.');
    expect(report).toContain('### What failed at 0:07.2');
    expect(report).toContain('Replay: https://replays.test/r/demo#t=5674');
    expect(report).toContain('8. Apply the coupon');
    expect(report).not.toContain('Place the order');
    expect(report).toContain('- Request: `GET /api/coupons/SPRING10` answered 404 Not Found');
    expect(report).toContain('- Console: `Coupon service answered 404`');
    expect(report).toContain('- Target: `#apply`');
  });
});

describe('serviceName and subjectOf', () => {
  it('names the service from the first meaningful path segment', () => {
    expect(
      ['https://shop.test/api/coupons/X', 'http://127.0.0.1:4173/api/orders', 'https://reports.demo.test/exports'].map((url) =>
        serviceName(url),
      ),
    ).toEqual(['coupon service', 'order service', 'export service']);
  });

  it('names a control by its id or test id, and quotes the step label otherwise', () => {
    expect([
      subjectOf({ label: 'Apply the coupon', selector: '#apply' }),
      subjectOf({ label: 'Save', selector: '[data-testid="save-view"]' }),
      subjectOf({ label: 'Open the cart', selector: '.cart > a' }),
    ]).toEqual(['Apply', 'Save view', '“Open the cart”']);
  });
});

describe('outline', () => {
  it('folds the pages before the failure to a summary and keeps the failing page open', () => {
    expect(outline(narrate(shop, collectErrors(shop))).map(({ name, failing, summary }) => [name, failing, summary])).toEqual([
      ['Home', false, 'Opened Home, scrolled the product grid and 3 more'],
      ['Checkout', true, 'Entered an email address, typed a coupon code and 2 more'],
    ]);
  });

  it('leads into the failure with the page before it and the two beats that came first', () => {
    const parts = leadIn(outline(narrate(shop, collectErrors(shop))));
    expect(parts.map(({ name, beats }) => [name, beats.map((beat) => beat.text)])).toEqual([
      ['Home', ['Opened Home', 'Scrolled the product grid', 'Added the tea to the cart', 'Added the mug to the cart', 'Opened the cart']],
      ['Checkout', ['Entered an email address', 'Typed a coupon code', 'Applied the coupon, but the coupon service turned it down']],
    ]);
  });

  it('leads into nothing on a passing run', () => {
    const signup = seed('demo-seed-signup');
    expect(leadIn(outline(narrate(signup, collectErrors(signup))))).toEqual([]);
  });

  it('reads a list aloud', () => {
    expect([listOf([]), listOf(['Home']), listOf(['Home', 'Cart']), listOf(['Home', 'Cart', 'Checkout'])]).toEqual([
      '',
      'Home',
      'Home and Cart',
      'Home, Cart and Checkout',
    ]);
  });
});

const pageBeat = (chapter: string, at: number) => ({ at, text: `Opened ${chapter}`, chapter });

describe('narrative', () => {
  it('tells a failed run page by page up to where it broke, then what ran after', () => {
    expect(narrative(narrate(shop, collectErrors(shop)))).toBe(
      'On Home the run scrolled the product grid, added the tea to the cart, then 2 more steps. On Checkout it entered an email address and typed a coupon code before it broke. 1 more step ran after that.',
    );
  });

  it('tells a passing run and says nothing failed', () => {
    const signup = seed('demo-seed-signup');
    expect(narrative(narrate(signup, collectErrors(signup)))).toMatch(
      /^On Join the run .+\. No request failed and the console logged no errors\.$/,
    );
  });

  it('folds the pages long before the failure into one sentence', () => {
    const beats = [
      pageBeat('Home', 0),
      pageBeat('Search', 1),
      pageBeat('Cart', 2),
      pageBeat('Pay', 3),
      { at: 4, text: 'Paid', failing: true as const },
    ];
    expect(narrative({ beats, failed: true })).toBe(
      'The run went through Home first. Then it opened Search. Then it opened Cart. Then it opened Pay before it broke.',
    );
  });
});

const HEADLINES: Record<string, string> = {
  'demo-seed-signup': 'Nothing failed in this run.',
  'demo-seed-checkout-error': 'Checkout failed when Apply got a 422 from the coupon service.',
  'demo-seed-dashboard-search': 'Nothing failed in this run.',
  'demo-seed-network-retry': 'Exports failed when Export got no answer from the export service.',
  'demo-seed-console-diagnostics': 'Nothing failed in this run.',
  'demo-seed-long-activity': 'Nothing failed in this run.',
};

describe.each([shop, human, ...replays].map((replay) => [replay.meta.id, replay] as const))('the story of %s', (id, replay) => {
  const story = narrate(replay, collectErrors(replay));
  const parts = outline(story);

  it.runIf(id in HEADLINES)('has the expected headline', () => {
    expect(story.headline).toBe(HEADLINES[id]);
  });

  it('flags a failing beat exactly when the run failed, at the failure', () => {
    const failing = story.beats.filter((beat) => beat.failing);
    expect(failing.map((beat) => beat.at)).toEqual(story.failed && story.beats.length ? [story.cause?.failure.at] : []);
  });

  it('keeps every beat in exactly one chapter, with at most one open', () => {
    expect(parts.flatMap((part) => part.beats)).toEqual(story.beats);
    expect(parts.filter((part) => part.failing).length).toBe(story.failed && story.beats.length ? 1 : 0);
  });

  it('tells a run with steps in a paragraph', () => {
    expect(narrative(story) !== undefined).toBe(story.beats.length > 0 && !story.beats[0]?.failing);
  });

  it('writes no dashes into the copy', () => {
    expect([story.headline, narrative(story) ?? '', ...parts.map((part) => part.summary)].join('\n')).not.toMatch(/[\u2013\u2014]/);
  });
});
