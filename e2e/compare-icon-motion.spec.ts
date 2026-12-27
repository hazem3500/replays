import { expect, test, type Locator } from '@playwright/test';

import { openReplay, origin } from './support.ts';

async function checkGesture(control: Locator, name: string) {
  const icon = control.locator(`svg[data-icon="${name}"]`);
  await expect(icon).toHaveCount(1);
  await control.hover();
  await expect(icon).toHaveAttribute('data-playing', '');
  await expect(icon).not.toHaveAttribute('data-playing', '');
  await control.press('Tab');
  await control.focus();
  await expect(icon).toHaveAttribute('data-playing', '');
  await expect(icon).not.toHaveAttribute('data-playing', '');
}

test('shared search icons animate on hover and focus without moving under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openReplay(page, `${origin()}/r/demo-shop?with=human-demo&layout=grid`);
  await page.getByRole('tab', { name: /^Network/ }).click();
  const controls = page.locator('.comparison-controls');
  await checkGesture(controls.getByRole('button', { name: 'Hide timeline', exact: true }), 'chart-column');
  await controls.getByRole('searchbox').fill('coupon');
  await checkGesture(controls.getByRole('button', { name: 'Clear search', exact: true }), 'x');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const control of await controls.locator('button:has(svg)').all()) {
    await control.hover();
    await control.press('Tab');
    await control.focus();
    await expect(control.locator('svg')).not.toHaveAttribute('data-playing', '');
  }
});

test('comparison controls share pointer and keyboard icon gestures and stay still with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openReplay(page, `${origin()}/r/demo-shop?with=human-demo&layout=grid`);
  const stage = page.getByTestId('compare-stage');
  for (const name of ['eye-off', 'maximize', 'x']) {
    await checkGesture(stage.locator(`.ct-action:has(svg[data-icon="${name}"])`).first(), name);
  }
  await checkGesture(page.locator('.ct-visibility-trigger'), 'sliders-horizontal');
  await stage.locator('.ct-action[data-hide]').first().click();
  await checkGesture(page.locator('.ct-hidden-chip'), 'plus');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.ct-hidden-chip').hover();
  await page.locator('.ct-hidden-chip').press('Tab');
  await page.locator('.ct-hidden-chip').focus();
  await expect(page.locator('svg.animated-icon[data-playing]')).toHaveCount(0);
  await page.locator('.ct-hidden-chip').click();
  for (const name of ['eye-off', 'maximize', 'x', 'sliders-horizontal']) {
    const control = page.locator(`:is(.ct-action, .ct-visibility-trigger):has(svg[data-icon="${name}"])`).first();
    await control.hover();
    await control.press('Tab');
    await control.focus();
    await expect(control.locator('svg')).not.toHaveAttribute('data-playing', '');
  }
});
