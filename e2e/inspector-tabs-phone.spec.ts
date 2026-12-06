import { expect, type Page, test } from '@playwright/test';

import { boxOf, openReplay, origin } from './support.ts';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });

test('on a phone the inspector tabs keep their labels in a sideways strip, counts sit beside the label', async ({ page }) => {
  await openReplay(page, `${origin()}/r/demo-shop`);
  await expect(page.locator('.inspector-tabs[data-icon-tabs]')).toHaveCount(0);
  const tabs = page.locator('.inspector-tabs .inspector-tab');
  const boxes = await tabs.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect()));
  expect(Math.min(...boxes.map((box) => box.height))).toBeGreaterThanOrEqual(44);
  expect(Math.min(...boxes.map((box) => box.width))).toBeGreaterThanOrEqual(44);
  for (const tab of await tabs.all()) await expect(tab).not.toHaveText('');

  // why: the strip scrolls rather than squeezing labels, and the page itself never scrolls sideways.
  const strip = page.locator('.inspector-tablist');
  expect(await strip.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const badged = tabs.filter({ has: page.locator('.tab-badge') }).first();
  await badged.tap();
  const label = await boxOf(badged.locator('.inspector-tab-label').first());
  const badge = await boxOf(badged.locator('.tab-badge').first());
  expect(badge.x).toBeGreaterThanOrEqual(label.x + label.width);
  expect(badge.y + badge.height).toBeGreaterThan(label.y);
  expect(badge.y).toBeLessThan(label.y + label.height);

  const tab = await boxOf(badged);
  const underline = await boxOf(page.locator('.inspector-tabs [data-slot="tabs-indicator"]'));
  expect(Math.abs(underline.x + underline.width / 2 - (tab.x + tab.width / 2))).toBeLessThanOrEqual(1);
});

/** The space between the composer's last row (its field, or the note under it while typing) and the screen's bottom. */
function composerGap(page: Page) {
  return page.evaluate(() => {
    const rows = [...(document.querySelector('.comment-composer')?.children ?? [])].map((row) => row.getBoundingClientRect());
    const bottom = Math.max(...rows.filter((row) => row.height > 0).map((row) => row.bottom));
    return Math.round(innerHeight - bottom);
  });
}

test('on a phone the comment composer sits on the bottom safe area, 8 px over it, and drops it while typing', async ({ page }) => {
  await openReplay(page, `${origin()}/r/demo-shop`);
  // why: edge-to-edge Chrome on Android reports the gesture bar as the bottom inset.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 34 } });
  await page.getByRole('tab', { name: /^Comments/ }).tap();
  await expect(page.locator('.comment-composer-box')).toBeVisible();
  await expect.poll(() => composerGap(page)).toBe(34 + 8);

  await page.locator('.comment-composer-input').focus();
  await expect.poll(() => composerGap(page)).toBe(8);

  await page.locator('.comment-composer-input').blur();
  await page.getByTestId('inspector-collapse').tap();
  await expect(page.locator('.comment-composer-box')).toBeHidden();
  const shell = await page.locator('.app-shell[data-mobile]').evaluate((element) => getComputedStyle(element).paddingBottom);
  expect(shell).toBe('34px');
});
