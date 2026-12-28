import { expect, type Page, test } from '@playwright/test';

import { boxOf, openReplay, origin } from './support.ts';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function enterFullscreen(page: Page) {
  await page.getByRole('button', { name: 'Fullscreen', exact: true }).filter({ visible: true }).first().tap();
  await expect(page.locator('.player-region')).toHaveJSProperty('offsetHeight', 844);
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.className)).toBe('player-region');
}

async function expectFitted(page: Page) {
  const stage = await boxOf(page.locator('.player-stage, .ct-area'));
  const controls = await boxOf(page.getByRole('group', { name: 'Playback controls' }));
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  expect(stage.height).toBeGreaterThan(viewport.height - 160);
  expect(stage.y + stage.height).toBeCloseTo(controls.y, 0);
  expect(controls.y + controls.height).toBeCloseTo(viewport.height, 0);
  const exit = await boxOf(page.getByRole('button', { name: 'Exit fullscreen', exact: true }).filter({ visible: true }));
  expect(exit.y).toBeGreaterThanOrEqual(controls.y);
  expect(exit.x + exit.width).toBeLessThanOrEqual(viewport.width);
}

for (const compare of [false, true]) {
  test(`${compare ? 'compared recordings' : 'a replay'} fills portrait fullscreen, rotates and restores the inline player`, async ({
    page,
  }) => {
    await openReplay(page, `${origin()}/r/demo-shop${compare ? '?with=human-demo&layout=grid' : ''}`);
    await enterFullscreen(page);
    await expectFitted(page);
    await page.getByRole('button', { name: 'Play', exact: true }).tap();
    const region = page.locator('.player-region');
    await expect(region).toHaveAttribute('data-controls-hidden', '', { timeout: 5000 });
    await expect(page.locator('.transport')).toHaveCSS('opacity', '0');
    await page.touchscreen.tap(195, 400);
    await expect(region).not.toHaveAttribute('data-controls-hidden');
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    await page.touchscreen.tap(195, 400);
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await page.touchscreen.tap(195, 400);
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
    await expect.poll(async () => (await boxOf(region)).height).toBe(390);
    await expectFitted(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await cdp.detach();
    await expect.poll(async () => (await boxOf(region)).height).toBe(844);
    await expectFitted(page);
    if ((await region.getAttribute('data-controls-hidden')) !== null) await page.touchscreen.tap(195, 400);
    await expect(page.locator('.transport')).toHaveCSS('opacity', '1');
    await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).filter({ visible: true }).tap();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
    expect((await boxOf(page.locator('.player-stage, .ct-area'))).height).toBeLessThan(400);
  });
}

test('keyboard focus reveals faded controls without removing them from the accessibility tree', async ({ page }) => {
  await openReplay(page, `${origin()}/r/demo-shop`);
  await enterFullscreen(page);
  await page.getByRole('button', { name: 'Play', exact: true }).tap();
  await expect(page.locator('.player-region')).toHaveAttribute('data-controls-hidden', '', { timeout: 5000 });
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeAttached();
  await page.keyboard.press('Tab');
  await expect(page.locator('.player-region')).not.toHaveAttribute('data-controls-hidden');
  await expect(page.locator('.transport')).toHaveCSS('opacity', '1');
  await page.evaluate(() => document.exitFullscreen());
  await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
});

test('does not offer fullscreen when the browser cannot fullscreen replay elements', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }));
  await openReplay(page, `${origin()}/r/demo-shop?with=human-demo&layout=grid`);
  await expect(page.getByRole('button', { name: 'Fullscreen', exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Playback controls' })).toBeVisible();
});
