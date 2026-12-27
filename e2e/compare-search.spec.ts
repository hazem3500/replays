import { expect, test } from '@playwright/test';

import { openReplay, origin } from './support.ts';

const url = () => `${origin()}/r/demo-shop?with=human-demo&layout=grid`;

// why: these flows catch a query lost by URL validation, a layout remount, or a narrow toolbar hiding its controls.
for (const width of [1280, 390]) {
  test(`one search filters every recording and reloads from its link at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openReplay(page, url());
    await page.getByRole('tab', { name: /^Network/ }).click();
    const search = page.getByRole('searchbox', { name: 'Search requests', exact: true });
    await expect(search).toHaveCount(1);
    await search.fill('coupon');
    await expect(page.locator('.compare-result-count').first()).toHaveText('1 of 8 requests');
    await expect(page.locator('[data-testid="split-column"] [data-testid="network-toolbar"]')).toHaveCount(0);
    await expect(page).toHaveURL(/filters=/);
    await page.reload();
    await page.getByRole('tab', { name: /^Network/ }).click();
    await expect(search).toHaveValue('coupon');
    await expect(page.locator('.compare-result-count').first()).toHaveText('1 of 8 requests');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await search.blur();
    await page.keyboard.press('Control+f');
    await expect(search).toBeFocused();
  });
}

test('Console shares one search and keeps its query in single view', async ({ page }) => {
  await openReplay(page, url());
  await page.getByRole('tab', { name: /^Console/ }).click();
  const search = page.getByRole('searchbox', { name: 'Search messages', exact: true });
  await expect(search).toHaveCount(1);
  await search.fill('coupon');
  await expect(page.getByTestId('split-column')).toHaveCount(2);
  await expect(page.locator('.compare-result-count').first()).toContainText('messages');
  await expect(page.locator('[data-testid="split-column"] .np-toolbar')).toHaveCount(0);
  await page.getByRole('radio', { name: 'Single', exact: true }).click();
  await expect(search).toHaveValue('coupon');
  await page.getByRole('radio', { name: 'Grid', exact: true }).click();
  await expect(search).toHaveValue('coupon');
});

test('Performance keeps one set of controls above the replay results', async ({ page }) => {
  await openReplay(page, url());
  await page.getByRole('tab', { name: /^Performance/ }).click();
  const controls = page.locator('.comparison-controls');
  await expect(controls.getByRole('button', { name: 'Blocking tasks', exact: true })).toHaveCount(1);
  await expect(controls.getByRole('button', { name: 'Details', exact: true })).toHaveCount(1);
  await expect(page.locator('[data-testid="split-column"] .pp-details-toggle')).toHaveCount(0);
  await controls.getByRole('button', { name: 'Blocking tasks', exact: true }).click();
  await controls.getByRole('button', { name: 'Worst first', exact: true }).click();
  await page.reload();
  await page.getByRole('tab', { name: /^Performance/ }).click();
  await expect(controls.getByRole('button', { name: 'Blocking tasks', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(controls.getByRole('button', { name: 'In order', exact: true })).toBeVisible();
});

test('invalid link filters are ignored and removing the link state restores unfiltered results', async ({ page }) => {
  const invalid = new URL(url());
  invalid.searchParams.set('filters', '{broken');
  await openReplay(page, invalid.href);
  await page.getByRole('tab', { name: /^Network/ }).click();
  const search = page.getByRole('searchbox', { name: 'Search requests', exact: true });
  await expect(search).toHaveValue('');
  await search.fill('coupon');
  await expect(page.locator('.compare-result-count').first()).toHaveText('1 of 8 requests');
  await page.goto(url());
  await page.getByRole('tab', { name: /^Network/ }).click();
  await expect(search).toHaveValue('');
  await expect(page.locator('.compare-result-count').first()).toHaveText('8 of 8 requests');
});

test('search and status survive switching between the single and grid layouts', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openReplay(page, url());
  await page.getByRole('tab', { name: /^Network/ }).click();
  await page.getByRole('searchbox', { name: 'Search requests', exact: true }).fill('coupon');
  await page.getByTestId('network-status-failed').click();
  await page.getByRole('button', { name: 'Show preflight', exact: true }).click();
  await page.getByRole('radio', { name: 'Single', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Search requests', exact: true })).toHaveValue('coupon');
  await expect(page.getByTestId('network-status-failed')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Show preflight', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('radio', { name: 'Grid', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Search requests', exact: true })).toHaveValue('coupon');
  await expect(page.locator('.compare-result-count').first()).toHaveText('1 of 8 requests');
});
