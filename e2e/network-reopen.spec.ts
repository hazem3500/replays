import { expect, test } from '@playwright/test';

import { openReplay, origin, serveApp } from './support.ts';

serveApp();

test('Network reopens on its list after another tab, alone and compared', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const source = (await (await page.request.get(`${origin()}/api/replays/demo-shop`)).json()) as { network: unknown };
  await page.route('**/api/replays/human-demo', async (route) => {
    const response = await route.fetch();
    const bundle = (await response.json()) as Record<string, unknown>;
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
