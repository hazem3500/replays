import { expect, test } from '@playwright/test';

import { boxOf, openReplay, openStepsRail, origin } from './support.ts';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('a fresh viewer at 1280 px opens with Steps open, and closing them is remembered after a reload', async ({ page }) => {
  await openReplay(page, `${origin()}/r/demo-shop`);
  await expect(page.getByRole('complementary', { name: 'Steps' })).toBeVisible();
  const seam = page.getByRole('separator', { name: 'Resize steps panel' });
  await page.keyboard.press(']');
  await expect(seam).toHaveAttribute('aria-valuenow', '0');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Show steps' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Steps' })).toBeHidden();
});

test('a fresh viewer below 1280 px opens with Steps collapsed, and opening them is remembered after a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openReplay(page, `${origin()}/r/demo-shop`);
  const viewer = page.locator('[data-rail-collapsed]');
  await expect(viewer).toHaveCount(1);
  await expect(page.getByRole('complementary', { name: 'Steps' })).toBeHidden();
  await openStepsRail(page);
  await expect(viewer).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('complementary', { name: 'Steps' })).toBeVisible();
  await expect(page.locator('[data-rail-collapsed]')).toHaveCount(0);
});

test('dragging Steps closed and reopening restores its saved width', async ({ page }) => {
  await openReplay(page, `${origin()}/r/demo-shop`);
  const rail = page.getByRole('complementary', { name: 'Steps' });
  const seam = page.getByRole('separator', { name: 'Resize steps panel' });
  await seam.press('End');
  await expect(seam).toHaveAttribute('aria-valuenow', '480');
  const before = (await boxOf(rail)).width;
  const handle = await boxOf(seam);
  await page.mouse.move(handle.x, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(1275, handle.y + handle.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(rail).toBeHidden();
  await page.getByRole('button', { name: 'Show steps' }).click();
  await expect(rail).toBeVisible();
  await expect.poll(async () => (await boxOf(rail)).width).toBe(before);
  await page.reload();
  await expect(rail).toBeVisible();
  await expect.poll(async () => (await boxOf(rail)).width).toBe(before);
});

test('the collapsed Steps separator stays inside the viewport and can be dragged open', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openReplay(page, `${origin()}/r/demo-shop`);
  const seam = page.getByRole('separator', { name: 'Resize steps panel' });
  await expect(seam).toHaveAttribute('aria-valuenow', '0');
  await expect(seam).toBeInViewport({ ratio: 1 });
  const handle = await boxOf(seam);
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 100, y, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole('complementary', { name: 'Steps' })).toBeVisible();
  await expect(seam).not.toHaveAttribute('aria-valuenow', '0');
  await seam.press('Enter');
  await expect(seam).toHaveAttribute('aria-valuenow', '0');
  await seam.press('Enter');
  await expect(page.getByRole('complementary', { name: 'Steps' })).toBeVisible();
});

for (const viewport of [
  { width: 800, height: 900 },
  { width: 1000, height: 540 },
]) {
  test(`Steps shares the inspector at ${viewport.width} by ${viewport.height} and keeps the chosen diagnostics tab across resize`, async ({
    page,
  }) => {
    await openReplay(page, `${origin()}/r/demo-shop`);
    await page.setViewportSize(viewport);
    const steps = page.getByTestId('steps-tab');
    await expect(page.getByRole('complementary', { name: 'Steps' })).toHaveCount(0);
    await expect(steps).toBeVisible();
    await steps.click();
    await expect(steps).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('step-timeline')).toBeVisible();
    await page.getByTestId('network-tab').click();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(steps).toHaveCount(0);
    await openStepsRail(page);
    await expect(page.getByTestId('network-tab')).toHaveAttribute('aria-selected', 'true');
    await page.setViewportSize(viewport);
    await expect(steps).toBeVisible();
    await expect(page.getByTestId('network-tab')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('complementary', { name: 'Steps' })).toHaveCount(0);
  });
}
