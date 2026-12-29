import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { boxOf, createSuite, openReplay, uniqueId, serveApp, gotoHydrated } from './support.ts';

const server = serveApp();

/** A suite with a passing run, a failing run and a run that never uploaded a recording. */
async function threeRuns(request: Parameters<typeof createSuite>[0]) {
  const suite = uniqueId('suite');
  const one = `${suite}-one`;
  const two = `${suite}-two`;
  await createSuite(request, server().origin, suite, [
    { id: 'attempt-1', label: 'Desktop: run 1', status: 'passed', replayId: one },
    { id: 'attempt-2', label: 'Desktop: run 2', status: 'failed', replayId: two },
    { id: 'attempt-3', label: 'Desktop: run 3', status: 'passed' },
  ]);
  return { suite, one, two };
}

test('a suite opens on its first failed run; J, Shift+J and Back move between runs', async ({ page }) => {
  const { suite, one, two } = await threeRuns(page.request);
  await page.goto(`${server().origin}/s/${suite}`);
  await expect(page).toHaveURL(new RegExp(`/s/${suite}/r/${two}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Desktop: run 2' })).toBeVisible();
  await expect(page.getByTestId('run-status')).toHaveText('Failed');
  const sidebar = page.getByRole('complementary', { name: 'Review suite' });
  await expect(sidebar.locator('[aria-current="page"]')).toHaveAttribute('data-replay-id', two);
  await expect(sidebar.locator('[aria-disabled="true"]')).toContainText('No recording');

  await page.getByTestId('network-tab').click();
  // Scrub past zero so a sticky shared playhead would fail the assertion after the run switch.
  const seek = page.getByRole('slider', { name: 'Seek' });
  const box = (await seek.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height / 2);
  await expect(page.getByTestId('playhead')).not.toHaveText('0:00.0');
  await page.keyboard.press('Shift+K');
  await expect(page).toHaveURL(new RegExp(`/r/${one}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Desktop: run 1' })).toBeVisible();
  // The inspector tab carries over; Single restarts the playhead (Grid/Spotlight keep the shared time).
  await expect(page.getByTestId('network-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('playhead')).toHaveText('0:00.0');

  await page.keyboard.press('Shift+J');
  await expect(page).toHaveURL(new RegExp(`/r/${two}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Desktop: run 2' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/r/${one}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Desktop: run 1' })).toBeVisible();
});

// why: switching a non-comparison suite used to drop the URL filters and reset every linked panel.
test('search stays in the link when switching suite runs and reloading', async ({ page }) => {
  const { suite, one, two } = await threeRuns(page.request);
  await openReplay(page, `${server().origin}/s/${suite}/r/${one}`);
  await page.getByTestId('network-tab').click();
  await page.getByTestId('network-search-toggle').click();
  await page.getByRole('searchbox', { name: 'Search requests', exact: true }).fill('coupon');
  await page.getByTestId('network-status-failed').click();
  // why: a time range is one recording's clock, so it must not follow the search onto another run.
  const ribbon = page.getByTestId('network-ribbon');
  const ribbonBox = await boxOf(ribbon);
  await page.mouse.move(ribbonBox.x + ribbonBox.width * 0.3, ribbonBox.y + ribbonBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(ribbonBox.x + ribbonBox.width * 0.7, ribbonBox.y + ribbonBox.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: /^Show all times/ })).toBeVisible();
  await expect(page).toHaveURL(/range/);
  await page.getByRole('complementary', { name: 'Review suite' }).locator(`[data-replay-id="${two}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/r/${two}\\?filters=`));
  await expect(page).not.toHaveURL(/range/);
  await expect(page.getByRole('button', { name: /^Show all times/ })).toHaveCount(0);
  await expect(page.getByRole('searchbox', { name: 'Search requests', exact: true })).toHaveValue('coupon');
  await expect(page.getByTestId('network-status-failed')).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await page.getByTestId('network-tab').click();
  await expect(page.getByRole('searchbox', { name: 'Search requests', exact: true })).toHaveValue('coupon');
  await expect(page.getByTestId('network-status-failed')).toHaveAttribute('aria-pressed', 'true');
});

test('a run without a source of its own shows the suite’s subject', async ({ page }) => {
  const { suite, one } = await threeRuns(page.request);
  await openReplay(page, `${server().origin}/s/${suite}/r/${one}`);
  await expect(page.getByTestId('source-chip')).toHaveAttribute('href', `https://github.com/example-org/${suite}/pull/9`);
});

test('a suite link with #step-n keeps the step on the landing run', async ({ page }) => {
  const { suite, two } = await threeRuns(page.request);
  await page.goto(`${server().origin}/s/${suite}#step-3`);
  await expect(page).toHaveURL(new RegExp(`/s/${suite}/r/${two}#step-3$`));
  await expect(page.getByTestId('step-timeline').locator('[data-step-index="2"]')).toHaveAttribute('aria-current', 'step');
});

test('the runs sidebar remembers both button and keyboard choices', async ({ page }) => {
  const { suite, one } = await threeRuns(page.request);
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto(`${server().origin}/s/${suite}/r/${one}`);
  const sidebar = page.getByRole('complementary', { name: 'Review suite' });
  const heading = sidebar.getByRole('heading', { name: `Review ${suite}` });
  await expect(heading).toBeVisible();
  await sidebar.getByRole('button', { name: 'Collapse runs sidebar' }).click();
  await expect(heading).toHaveCount(0);
  await page.reload();
  await expect(sidebar.getByRole('button', { name: 'Expand runs sidebar' })).toBeVisible();
  await page.keyboard.press('[');
  await expect(heading).toBeVisible();
  await page.reload();
  await expect(heading).toBeVisible();
});

test('at 390 px the sidebar becomes a run switcher in the topbar title', async ({ page }) => {
  // Long labels wrap in the phone title sheet so the selected check/status centering is real geometry.
  const longOne = 'Turning the mock on from a review link, so the phone run sheet wraps this label onto a second line';
  const longTwo = 'A second wrapped run label for switching away from the selected two-line row';
  const suite = uniqueId('suite');
  const one = `${suite}-one`;
  const two = `${suite}-two`;
  await createSuite(page.request, server().origin, suite, [
    { id: 'attempt-1', label: longOne, status: 'passed', replayId: one },
    { id: 'attempt-2', label: longTwo, status: 'failed', replayId: two },
    { id: 'attempt-3', label: 'Desktop: run 3', status: 'passed' },
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${server().origin}/s/${suite}/r/${one}`);
  await expect(page.getByRole('complementary', { name: 'Review suite' })).toHaveCount(0);
  await expect(page.getByRole('tablist', { name: 'Replay diagnostics' })).toBeInViewport({ ratio: 1 });
  // why: the phone title is the run switcher, named with the run's position ahead of its label.
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(`${longOne}$`) })).toBeVisible();
  await expect(page.getByTestId('compare-stage')).toHaveCount(0);
  await expect(page.getByTestId('phone-switch')).toHaveCount(0);
  await page.getByTestId('title-menu').click();
  const selected = page.getByRole('menuitemradio', { checked: true });
  await expect(selected).toContainText(longOne.slice(0, 24));
  const label = selected.locator('.run-picker-label');
  await expect.poll(async () => (await label.boundingBox())?.height ?? 0).toBeGreaterThan(20);
  await expect
    .poll(async () => {
      const check = await selected.locator('[data-slot="dropdown-menu-radio-item-indicator"]').boundingBox();
      const status = await selected.locator('.status-dot').boundingBox();
      if (!check || !status) return Number.POSITIVE_INFINITY;
      const checkMid = check.y + check.height / 2;
      const statusMid = status.y + status.height / 2;
      return Math.abs(checkMid - statusMid);
    })
    .toBeLessThan(4);
  await page.getByRole('menuitemradio', { name: new RegExp(longTwo.slice(0, 24)) }).click();
  await expect(page).toHaveURL(new RegExp(`/r/${two}$`));
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(`${longTwo}$`) })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('the index nests a suite’s runs, and a run whose replay expired is skipped and marked', async ({ page }) => {
  const { suite, one, two } = await threeRuns(page.request);
  // Retention prunes the replay; the suite still references it.
  await rm(join(server().dataDir, two), { recursive: true });
  await page.goto(`${server().origin}/s/${suite}`);
  await expect(page).toHaveURL(new RegExp(`/r/${one}$`));
  const sidebar = page.getByRole('complementary', { name: 'Review suite' });
  await expect(sidebar.locator('[aria-current="page"]')).toHaveAttribute('data-replay-id', one);
  await expect(sidebar.locator('[aria-disabled="true"]').first()).toContainText('Expired');

  await gotoHydrated(page, `${server().origin}/`);
  await page.getByRole('button', { name: new RegExp(`^Runs of Review ${suite}`) }).click();
  const menu = page.getByRole('menu', { name: `Runs of Review ${suite}` });
  await expect(menu.getByRole('menuitem', { name: /Desktop: run 1/ })).toHaveAttribute('href', new RegExp(`/r/${one}$`));
  await expect(menu.getByRole('menuitem', { name: /Desktop: run 2, Expired/ })).toHaveAttribute('aria-disabled', 'true');
});

test('a comparison suite opens single and retains grid switching and layout history', async ({ page }) => {
  const { suite, one } = await threeRuns(page.request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openReplay(page, `${server().origin}/s/${suite}?view=compare&layout=single`);
  const tiles = page.getByTestId('compare-stage').locator('.ct-tile');
  await expect(page.getByTestId('compare-stage')).toHaveAttribute('data-layout', 'single');
  await expect(page.locator('.ct-tile[data-captioned]')).toHaveCount(0);
  await page.getByTestId('layout-switch').getByRole('radio', { name: 'Grid', exact: true }).click();
  await expect(page.getByTestId('compare-stage')).toHaveAttribute('data-layout', 'grid');
  await expect(tiles.locator('.ct-name')).toHaveText(['Run 1', 'Run 2']);
  await expect(page.getByTestId('compare-scope').getByRole('radio')).toHaveText(['Run 1', 'Run 2']);
  await expect(page.locator('.ct-tile iframe')).toHaveCount(2);
  await page.locator('.ct-tile iframe').evaluateAll((frames) => {
    for (const frame of frames) frame.setAttribute('data-marked', '');
  });
  await page.getByRole('complementary', { name: 'Review suite' }).locator(`[data-replay-id="${one}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/r/${one}\\?view=compare$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Desktop: run 1' })).toBeVisible();
  await page.getByTestId('layout-switch').getByRole('radio', { name: 'Single' }).click();
  await expect(page).toHaveURL(new RegExp(`/r/${one}\\?view=compare&layout=single$`));
  await expect(page.locator('.ct-tile[data-captioned]')).toHaveCount(0);
  await page.goBack();
  await expect(page.getByTestId('compare-stage')).toHaveAttribute('data-layout', 'grid');
  await page.goForward();
  await expect(page.getByTestId('compare-stage')).toHaveAttribute('data-layout', 'single');
  await page.getByTestId('layout-switch').getByRole('radio', { name: 'Grid', exact: true }).click();
  await expect(page.getByTestId('compare-stage')).toHaveAttribute('data-layout', 'grid');
  await expect(page.locator('.ct-tile iframe[data-marked]')).toHaveCount(2);
});

test('each grid tile names its run in a caption row with its sidebar colour', async ({ page }) => {
  const { suite, one, two } = await threeRuns(page.request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openReplay(page, `${server().origin}/s/${suite}?view=compare`);
  const sidebar = page.getByRole('complementary', { name: 'Review suite' });
  const stage = page.getByTestId('compare-stage');
  for (const id of [one, two]) {
    const swatch = await sidebar
      .locator(`[data-replay-id="${id}"] .run-swatch`)
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    await expect
      .poll(() =>
        stage.locator(`[data-tile-id="${id}"] .ct-label .ct-swatch`).evaluate((element) => getComputedStyle(element).backgroundColor),
      )
      .toBe(swatch);
  }
  const tile = stage.locator(`[data-tile-id="${two}"]`);
  const label = tile.locator('.ct-label');
  await expect(label).toBeVisible();
  await expect(label).toHaveText('Run 2');
  // invariant: the caption row sits above the recorded page, never on it.
  const [caption, picture] = await Promise.all([boxOf(label), boxOf(tile.locator('.ct-picture'))]);
  expect(picture.y).toBeGreaterThanOrEqual(caption.y + caption.height - 1);
});

test('a suite that is not a comparison has no layout switcher and swaps runs in place', async ({ page }) => {
  const { suite, one, two } = await threeRuns(page.request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openReplay(page, `${server().origin}/s/${suite}/r/${two}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Desktop: run 2' })).toBeVisible();
  await expect(page.getByTestId('layout-switch')).toHaveCount(0);
  await expect(page.getByTestId('compare-stage')).toHaveCount(0);
  await page.getByRole('complementary', { name: 'Review suite' }).locator(`[data-replay-id="${one}"]`).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Desktop: run 1' })).toBeVisible();
  await expect(page.getByTestId('layout-switch')).toHaveCount(0);
});

for (const search of ['?view=compare&layout=grid', '?view=compare&layout=spotlight', '?view=compare', '?view=compare&layout=single']) {
  test(`a suite honors explicit layout intent ${search}`, async ({ page }) => {
    const { suite, two } = await threeRuns(page.request);
    await openReplay(page, `${server().origin}/s/${suite}/r/${two}${search}`);
    let expected = 'grid';
    if (search.includes('spotlight')) expected = 'spotlight';
    if (search.includes('single')) expected = 'single';
    await expect(page.getByTestId('compare-stage')).toHaveAttribute('data-layout', expected);
    await expect(page.locator('.ct-tile[data-captioned]')).toHaveCount(expected === 'single' ? 0 : 2);
  });
}

test('on phones a suite row puts its run strip on the line under its meta, a short suite as well as a long one', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const short = uniqueId('short');
  const long = uniqueId('long');
  await createSuite(page.request, server().origin, short, [{ id: 'attempt-1', label: 'Desktop', status: 'passed' }]);
  const runs = Array.from({ length: 8 }, (_, index) => ({
    id: `attempt-${index + 1}`,
    label: `Run ${index + 1}`,
    status: 'passed' as const,
  }));
  await createSuite(page.request, server().origin, long, runs);
  await page.goto(`${server().origin}/`);
  for (const id of [short, long]) {
    const row = page.locator('.feed-suite', { has: page.getByRole('link', { name: new RegExp(`^Review ${id},`) }) });
    const facts = await boxOf(row.locator('.feed-facts'));
    const strip = await boxOf(row.getByRole('button', { name: new RegExp(`^Runs of Review ${id}`) }));
    expect(strip.y).toBeGreaterThanOrEqual(facts.y + facts.height);
  }
});

test('the suite thumbnail and title both open the card in grid view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { suite } = await threeRuns(page.request);
  for (const target of ['thumbnail', 'title'] as const) {
    await gotoHydrated(page, server().origin);
    const grid = page.getByRole('button', { name: 'Grid', exact: true });
    if ((await grid.getAttribute('aria-pressed')) !== 'true') await grid.click();
    const card = page.locator(`[data-entry-id="suite:${suite}"]`);
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-view', 'grid');
    if (target === 'thumbnail') {
      const poster = card.locator('.shuffle-window > .poster:not(.poster-outgoing)');
      const box = await boxOf(poster);
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await expect
        .poll(() => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('a')?.classList.contains('row-target'), point))
        .toBe(true);
      await page.mouse.click(point.x, point.y);
    } else await card.locator('.row-target').click();
    await expect(page).toHaveURL(new RegExp(`/s/${suite}/r/`));
  }
});

test('Motion keeps the original card lift and preserves the entry through list and grid changes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1280, height: 800 });
  const { suite } = await threeRuns(page.request);
  await gotoHydrated(page, server().origin);
  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.hasAttribute('data-feed-transition'))).toBe(false);
  const card = page.locator(`[data-entry-id="suite:${suite}"]`);
  await expect(card).toBeVisible();
  await card.evaluate((element) => element.setAttribute('data-persistent-entry', ''));
  const before = await boxOf(card);
  await card.hover();
  await expect.poll(async () => Math.abs((await boxOf(card)).y - before.y + 2)).toBeLessThan(0.25);
  await expect(card.locator('.feed-hover')).toHaveCSS('opacity', '1');
  await page.mouse.move(0, 0);
  await expect.poll(async () => Math.abs((await boxOf(card)).y - before.y)).toBeLessThan(0.25);
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.hasAttribute('data-feed-transition'))).toBe(false);
  await expect(card).toHaveAttribute('data-persistent-entry', '');
  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.hasAttribute('data-feed-transition'))).toBe(false);
  await expect(card).toHaveAttribute('data-persistent-entry', '');
});

test('the redesigned sidebar keeps full suite headings and readable run identities when an old narrow width was saved', async ({
  page,
}) => {
  const suite = uniqueId('checkout-design-review-before-after-across-browsers');
  const before = `${suite}-before`;
  await createSuite(page.request, server().origin, suite, [
    { id: 'before', label: 'Checkout design review · Before · fictional demo', status: 'passed', replayId: before },
    { id: 'after', label: 'Checkout design review · After · fictional demo', status: 'passed', replayId: `${suite}-after` },
  ]);
  await page.addInitScript(() => localStorage.setItem('suite-sidebar-width', '201'));
  await page.setViewportSize({ width: 1000, height: 800 });
  await openReplay(page, `${server().origin}/s/${suite}/r/${before}`);
  const sidebar = page.getByRole('complementary', { name: 'Review suite' });
  expect((await boxOf(sidebar)).width).toBeGreaterThanOrEqual(240);
  const heading = sidebar.getByRole('heading', { name: `Review ${suite}` });
  expect(await heading.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
  await expect(sidebar.locator('.run-label')).toHaveText(['Before', 'After']);
  await expect(sidebar.locator('.suite-sidebar-overview')).toContainText('2 runs');
  expect(
    await sidebar.locator('.suite-sidebar-overview').evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(1);
  await expect(sidebar.locator('[aria-current="page"]')).toHaveAccessibleName(/Checkout design review · Before · fictional demo/);
  const selected = sidebar.locator('[aria-current="page"]');
  expect(await selected.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
});

test.describe('Add a recording', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  test('is offered on a single replay and in no part of a suite', async ({ page }) => {
    const more = page.getByRole('button', { name: 'More actions', exact: true });

    await openReplay(page, `${server().origin}/r/demo-shop`);
    await more.click();
    await page.getByTestId('view-submenu-trigger').click();
    await expect(page.getByTestId('compare-with')).toHaveText('Compare with…');
    await page.keyboard.press('Escape');

    const { suite } = await threeRuns(page.request);
    await openReplay(page, `${server().origin}/s/${suite}?view=compare`);
    await expect(page.getByTestId('compare-stage')).toBeVisible();
    await more.click();
    await expect(page.getByTestId('delete-replay')).toBeVisible();
    await expect(page.getByTestId('compare-with')).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Add a recording' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    const solo = uniqueId('solo');
    const run = `${solo}-run`;
    await createSuite(page.request, server().origin, solo, [{ id: 'only', label: 'Only run', status: 'passed', replayId: run }]);
    await openReplay(page, `${server().origin}/s/${solo}/r/${run}`);
    await expect(page.getByTestId('compare-stage')).toHaveCount(0);
    await more.click();
    await expect(page.getByTestId('delete-replay')).toBeVisible();
    await expect(page.getByTestId('compare-with')).toHaveCount(0);
  });
});

const timed = (group: string, target: string, ms: number) => ({ group, target, measure: 'Entries visible', measureMs: ms });

test('a grouped suite lists targets per group with medians and the change from the baseline', async ({ page }) => {
  const suite = uniqueId('suite');
  const id = (name: string) => `${suite}-${name}`;
  await createSuite(
    page.request,
    server().origin,
    suite,
    [
      { id: 'a1', label: 'Cold open: main 1', status: 'passed', replayId: id('a1'), ...timed('Cold open', 'main', 2600) },
      { id: 'a2', label: 'Cold open: main 2', status: 'passed', replayId: id('a2'), ...timed('Cold open', 'main', 2800) },
      { id: 'b1', label: 'Cold open: change 1', status: 'passed', replayId: id('b1'), ...timed('Cold open', '#6879', 1900) },
      { id: 'b2', label: 'Cold open: change 2', status: 'passed', replayId: id('b2'), ...timed('Cold open', '#6879', 2000) },
      { id: 'b3', label: 'Cold open: change 3', status: 'passed', replayId: id('b3'), ...timed('Cold open', '#6879', 2100) },
      { id: 'c1', label: 'Smoke', status: 'passed', replayId: id('c1') },
    ],
    undefined,
    { baseline: 'main' },
  );
  await page.goto(`${server().origin}/s/${suite}`);
  const sidebar = page.getByRole('complementary', { name: 'Review suite' });
  await expect(sidebar.getByTestId('suite-group-head')).toHaveText([/Cold open.*main.*baseline.*vs.*#6879/, /Other runs/]);
  const summaries = sidebar.getByTestId('target-summary');
  await expect(summaries.nth(0)).toContainText('2 samples');
  await expect(summaries.nth(1)).toContainText('3 samples');
  await expect(summaries.nth(1)).toContainText('Entries visible');
  await expect(summaries.nth(1)).toContainText('2.0 s');
  await expect(sidebar.getByTestId('target-delta')).toHaveText('−26%');

  await sidebar.getByRole('button', { name: /#6879, 3 samples/ }).click();
  await expect(page).toHaveURL(new RegExp(`/r/${id('b1')}$`));
  await expect(sidebar.getByRole('button', { name: /sample 3, 2\.1 s/ })).toBeVisible();
  await expect(page.getByTestId('run-headline')).toContainText('Cold open on #6879: Entries visible after 1.9 s');
  await expect(page.getByTestId('run-headline')).toContainText('median of 3: 2.0 s');
  await expect(page.getByTestId('run-headline')).toContainText('main 2.7 s (−26%)');
});

test('a run summary leads the Overview tab, not above the recording', async ({ page }) => {
  const suite = uniqueId('suite');
  const one = `${suite}-one`;
  const two = `${suite}-two`;
  await createSuite(page.request, server().origin, suite, [
    {
      id: 'brief-1',
      label: 'Desktop: run 1',
      status: 'passed',
      replayId: one,
      summary:
        'Checked: the over-fee warning on two invoice lines.\n\n- Result: Pass\n- Observed: both lines turn amber.\n- Observed: the total is unchanged.',
    },
    { id: 'brief-2', label: 'Desktop: run 2', status: 'passed', replayId: two },
  ]);
  await openReplay(page, `${server().origin}/s/${suite}/r/${one}`);
  await expect(page.getByRole('region', { name: 'About this run' })).toHaveCount(0);
  // why: the panel shows the summary's result as its one-line answer; the rest of the summary opens on demand.
  await expect(page.getByTestId('overview-verdict')).toContainText('Pass');
  await page.getByTestId('glance-details').click();
  const summary = page.getByTestId('overview-run-summary');
  await expect(summary).toContainText('the over-fee warning on two invoice lines.');
  await expect(summary).toContainText('the total is unchanged.');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('glance-details-dialog')).toHaveCount(0);

  await page.keyboard.press('Shift+J');
  await expect(page).toHaveURL(new RegExp(`/r/${two}$`));
  await expect(page.getByTestId('overview-verdict')).toHaveCount(0);
  await expect(page.getByTestId('overview-run-summary')).toHaveCount(0);
});
