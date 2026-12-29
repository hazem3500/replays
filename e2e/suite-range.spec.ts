import { expect, test } from '@playwright/test';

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
