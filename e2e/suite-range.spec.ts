import { expect, type Page, test } from '@playwright/test';

import { boxOf, cloneBundle, createSuite, openReplay, postBundle, serveApp, uniqueId } from './support.ts';

const server = serveApp();

// why: a Performance time range is one recording's clock; the run switch used to carry it to the next run through the link.
test('a Performance time range stays with the run it was picked on', async ({ page }) => {
  const suite = uniqueId('perf-range');
  await createSuite(page.request, server().origin, suite, [
    { id: 'a', label: 'Run A', status: 'passed' },
    { id: 'b', label: 'Run B', status: 'passed' },
  ]);
  for (const run of ['a', 'b']) {
    const { context: _context, ...bundle } = await cloneBundle(page.request, server().origin, 'demo-shop', `${suite}-${run}`);
    await postBundle(page.request, server().origin, {
      ...bundle,
      suiteRun: { suiteId: suite, runId: run },
      performance: {
        supported: ['paint', 'longtask'],
        layoutShifts: [],
        entries: [
          { at: 500, kind: 'first-contentful-paint', value: 500 },
          { at: 3000, kind: 'long-task', value: 120 },
          { at: 5000, kind: 'long-task', value: 90 },
        ],
        frames: Array.from({ length: 9 }, (_, index) => ({ at: index * 1000, frames: 100, elapsed: 1000, dropped: 1 })),
      },
    });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await openReplay(page, `${server().origin}/s/${suite}/r/${suite}-a`);
  await page.getByTestId('performance-tab').click();
  const ribbon = await boxOf(page.getByTestId('performance-ribbon'));
  await page.mouse.move(ribbon.x + ribbon.width * 0.3, ribbon.y + ribbon.height / 2);
  await page.mouse.down();
  await page.mouse.move(ribbon.x + ribbon.width * 0.7, ribbon.y + ribbon.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Clear the time range' })).toBeVisible();
  await page.getByRole('complementary', { name: 'Review suite' }).locator(`[data-replay-id="${suite}-b"]`).click();
  await expect(page).toHaveURL(new RegExp(`/r/${suite}-b`));
  await expect(page.getByTestId('performance-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Clear the time range' })).toHaveCount(0);
  await expect(page).not.toHaveURL(/performanceRange/);
});

const RANGES = {
  network: { status: 'all', type: 'all', text: 'keep', range: { from: 0, to: 4000 } },
  performanceRange: { from: 1000, to: 3000 },
};

const filtersOf = (page: Page): Record<string, unknown> => JSON.parse(new URL(page.url()).searchParams.get('filters') ?? '{}');

/** Two flows, each recorded on main and on a change, so a group is a comparison of two runs. */
async function twoFlows(page: Page) {
  const suite = uniqueId('range-groups');
  const runs = ['calendar', 'tasks'].flatMap((group) =>
    (['main', 'pr'] as const).map((target) => ({
      id: `${group}-${target}`,
      label: `${target}: ${group}`,
      status: 'passed' as const,
      group,
      target,
      replayId: `${suite}-${group}-${target}`,
    })),
  );
  await createSuite(page.request, server().origin, suite, runs, undefined, { baseline: 'main' });
  const url = (run: string, view: string) =>
    `${server().origin}/s/${suite}/r/${suite}-${run}?view=${view}&filters=${encodeURIComponent(JSON.stringify(RANGES))}`;
  return { suite, url, rail: page.getByRole('complementary', { name: 'Review suite' }) };
}

for (const view of ['compare', 'performance']) {
  // why: the sidebar's run switch copied the address, so the next flow opened filtered to the previous recording's clock.
  test(`switching to another group in ${view} drops the time ranges and keeps the search`, async ({ page }) => {
    const { suite, url, rail } = await twoFlows(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await openReplay(page, url('calendar-main', view));
    await expect(page.getByTestId('compare-stage')).toBeVisible();

    await rail.locator(`[data-replay-id="${suite}-calendar-pr"]`).click();
    await expect(page).toHaveURL(new RegExp(`/r/${suite}-calendar-pr`));
    expect(filtersOf(page)).toEqual(RANGES);

    await rail.locator(`[data-replay-id="${suite}-tasks-main"]`).click();
    await expect(page).toHaveURL(new RegExp(`/r/${suite}-tasks-main`));
    expect(filtersOf(page)).toEqual({ network: { status: 'all', type: 'all', text: 'keep' } });
    expect(page.url()).toContain(`view=${view}`);
  });
}

test('switching runs in the Single layout of a comparison drops the time ranges and keeps the search', async ({ page }) => {
  const suite = uniqueId('range-single');
  await createSuite(page.request, server().origin, suite, [
    { id: 'a', label: 'Run A', status: 'passed', replayId: `${suite}-a` },
    { id: 'b', label: 'Run B', status: 'passed', replayId: `${suite}-b` },
  ]);
  await page.setViewportSize({ width: 1280, height: 900 });
  const filters = encodeURIComponent(JSON.stringify(RANGES));
  await openReplay(page, `${server().origin}/s/${suite}/r/${suite}-a?view=compare&layout=single&filters=${filters}`);
  await expect(page.getByTestId('compare-stage')).toHaveAttribute('data-layout', 'single');
  await page.getByRole('complementary', { name: 'Review suite' }).locator(`[data-replay-id="${suite}-b"]`).click();
  await expect(page).toHaveURL(new RegExp(`/r/${suite}-b`));
  expect(filtersOf(page)).toEqual({ network: { status: 'all', type: 'all', text: 'keep' } });
  expect(page.url()).toContain('layout=single');
});
