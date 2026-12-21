import { expect, test } from '@playwright/test';

import { createSuite, openReplay, serveApp, uniqueId } from './support.ts';

const server = serveApp();

/** A suite of two flows and an ungrouped smoke run, every run recorded. */
async function groupedSuite(request: Parameters<typeof createSuite>[0]) {
  const suite = uniqueId('suite');
  const id = (name: string) => `${suite}-${name}`;
  await createSuite(request, server().origin, suite, [
    { id: 'a1', label: 'Timer: start', status: 'passed', replayId: id('a1'), group: 'Timer' },
    { id: 'a2', label: 'Timer: stop', status: 'failed', replayId: id('a2'), group: 'Timer' },
    { id: 'b1', label: 'Calendar: drag', status: 'passed', replayId: id('b1'), group: 'Calendar' },
    { id: 'c1', label: 'Smoke', status: 'passed', replayId: id('c1') },
  ]);
  return { suite, id };
}

test('the slim rail groups runs of one flow under a chip that folds them', async ({ page }) => {
  const { suite, id } = await groupedSuite(page.request);
  await openReplay(page, `${server().origin}/s/${suite}/r/${id('b1')}`);
  await page.getByRole('button', { name: 'Collapse runs sidebar' }).click();
  const rail = page.getByRole('complementary', { name: 'Review suite' });
  const groups = rail.getByTestId('rail-group');
  await expect(groups).toHaveCount(3);
  await expect(rail.getByRole('button', { name: /^Timer, 2 runs, failed$/ })).toHaveAttribute('aria-expanded', 'true');
  await expect(groups.nth(0).locator('.suite-run-item')).toHaveCount(2);

  await rail.getByRole('button', { name: /^Timer, 2 runs/ }).click();
  await expect(rail.getByRole('button', { name: /^Timer, 2 runs/ })).toHaveAttribute('aria-expanded', 'false');
  await expect(groups.nth(0).locator('.suite-run-item')).toHaveCount(0);
});

test('moving to a run inside a folded group opens that group', async ({ page }) => {
  const { suite, id } = await groupedSuite(page.request);
  await openReplay(page, `${server().origin}/s/${suite}/r/${id('b1')}`);
  await page.getByRole('button', { name: 'Collapse runs sidebar' }).click();
  const rail = page.getByRole('complementary', { name: 'Review suite' });
  await rail.getByRole('button', { name: /^Timer, 2 runs/ }).click();
  await page.keyboard.press('Shift+K');
  await expect(page).toHaveURL(new RegExp(`/r/${id('a2')}$`));
  await expect(rail.getByRole('button', { name: /^Timer, 2 runs/ })).toHaveAttribute('aria-expanded', 'true');
  await expect(rail.locator(`[data-replay-id="${id('a2')}"]`)).toHaveAttribute('aria-current', 'page');
});

test('compared runs show their branch square, and a section whose runs failed unrecorded reads failed', async ({ page }) => {
  const suite = uniqueId('suite');
  const runs = ['Calendar', 'Tasks'].flatMap((group) =>
    (['main', '#9926'] as const).map((target) => {
      const id = `${group.toLowerCase()}-${target === 'main' ? 'main' : 'pr'}`;
      return group === 'Tasks'
        ? { id, label: `${target}: ${group}`, status: 'failed' as const, group, target }
        : { id, label: `${target}: ${group}`, status: 'passed' as const, group, target, replayId: `${suite}-${id}` };
    }),
  );
  await createSuite(page.request, server().origin, suite, runs, undefined, { baseline: 'main' });
  await openReplay(page, `${server().origin}/s/${suite}/r/${suite}-calendar-main?view=compare`);
  await expect(page.getByTestId('compare-stage')).toBeVisible();
  await page.getByRole('button', { name: 'Collapse runs sidebar' }).click();
  const rail = page.getByRole('complementary', { name: 'Review suite' });
  await expect(rail.locator('.run-branch')).toHaveCount(4);
  expect((await rail.locator('.run-monogram').allTextContents()).join('')).toBe('');
  await expect(rail.getByRole('button', { name: /^Tasks, 2 runs, failed$/ })).toBeVisible();
  await expect(rail.getByRole('button', { name: /^Calendar, 2 runs, passed$/ })).toBeVisible();
});

test('each inspector tab shows at most one count and speaks the totals', async ({ page }) => {
  await openReplay(page, `${server().origin}/r/demo-shop`);
  for (const tab of ['console', 'network', 'performance']) {
    expect(await page.getByTestId(`${tab}-tab`).locator('.tab-badge').count()).toBeLessThanOrEqual(1);
  }
  await expect(page.getByTestId('network-tab')).toHaveAttribute('aria-label', /^Network, \d+ requests?/);
});
