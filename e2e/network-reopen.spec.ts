import { expect, test } from '@playwright/test';

import { cloneBundle, openReplay, origin, serveApp } from './support.ts';

serveApp();

test('Network reopens on its list after another tab, alone and compared', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const source = await cloneBundle(page.request, origin(), 'demo-shop', 'source');
  await page.route('**/api/replays/human-demo', async (route) => {
    const response = await route.fetch();
    const bundle: unknown = await response.json();
    if (!bundle || typeof bundle !== 'object') throw new Error('Missing replay bundle');
    await route.fulfill({ response, json: { ...bundle, network: source.network } });
  });
  for (const url of [`${origin()}/r/demo-shop`, `${origin()}/r/demo-shop?with=human-demo&layout=grid`]) {
    await openReplay(page, url);
    await page.getByRole('tab', { name: /^Network/ }).click();
    const row = page.locator('[data-request-id="request-1"]').first();
    await row.click();
    await expect(row).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('tab', { name: /^Console/ }).click();
    await page.getByRole('tab', { name: /^Network/ }).click();
    await expect(page.locator('[data-request-id="request-1"]').first()).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('request-detail')).toHaveCount(0);
    await page.locator('[data-request-id="request-1"]').first().press('Enter');
    await expect(page.locator('[data-request-id="request-1"]').first()).toHaveAttribute('aria-expanded', 'true');
  }
});
