import { expect, test, type Locator, type Page } from '@playwright/test';

import { boxOf, createSuite, openReplay, serveApp, uniqueId } from './support.ts';

const server = serveApp();

test.describe('coarse pointer comparison', () => {
  test.use({ hasTouch: true });
  test('hides a replay through the persistent picker instead of a hover action', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 900 });
    await openReplay(page, `${server().origin}/r/demo-shop?with=human-demo&layout=grid`);
    const stage = page.getByTestId('compare-stage');
    await expect(stage.locator('.ct-action[data-hide]').first()).toBeHidden();
    const trigger = page.getByRole('button', { name: '2 of 2 shown' });
    expect((await boxOf(trigger)).height).toBeGreaterThanOrEqual(44);
    await trigger.tap();
    const checkbox = page.getByRole('checkbox').first();
    await checkbox.locator('..').tap({ position: { x: 90, y: 22 } });
    await expect(checkbox).not.toBeChecked();
    await expect(stage.locator('.ct-tile')).toHaveCount(1);
    await page.keyboard.press('Escape');
    const restore = page.locator('.ct-hidden-chip');
    expect((await boxOf(restore)).height).toBeGreaterThanOrEqual(44);
    await restore.tap();
    await expect(stage.locator('.ct-tile')).toHaveCount(2);
  });
});

async function hideReplay(page: Page, hide: Locator, touch: boolean) {
  if (!touch) {
    await hide.focus();
    await hide.press('Enter');
    return;
  }
  const hideBox = await boxOf(hide);
  const fullscreenBox = await boxOf(page.getByTestId('phone-switch').getByRole('button', { name: 'Fullscreen', exact: true }));
  expect(hideBox.width).toBeGreaterThanOrEqual(44);
  expect(hideBox.height).toBeGreaterThanOrEqual(44);
  expect(fullscreenBox.x - hideBox.x - hideBox.width).toBeGreaterThanOrEqual(8);
  await hide.tap();
}

async function togglePickerRow(page: Page) {
  for (const target of await page.locator('.ct-visibility-option label, .ct-only, .ct-visibility-trigger').all()) {
    await expect.poll(async () => (await boxOf(target)).height).toBeGreaterThanOrEqual(44);
  }
  const checkbox = page.getByRole('checkbox', { name: 'Other', exact: true });
  await checkbox.locator('..').tap({ position: { x: 90, y: 22 } });
  await expect(checkbox).not.toBeChecked();
}

for (const width of [1440, 390]) {
  test.describe(`${width} px input`, () => {
    test.use({ hasTouch: width === 390 });
    test(`hides and restores suite replays without replacing the players that stay at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const suite = uniqueId('visibility');
      const ids = ['main', 'candidate', 'other'].map((name) => `${suite}-${name}`);
      await createSuite(
        page.request,
        server().origin,
        suite,
        ['Main', 'Candidate', 'Other'].map((name, index) => ({
          id: String(index),
          label: name,
          target: name,
          group: 'Checkout',
          status: 'passed',
          replayId: `${suite}-${name.toLowerCase()}`,
        })),
        undefined,
        { baseline: 'Main' },
      );
      await openReplay(page, `${server().origin}/s/${suite}/r/${ids[0]}?view=compare`);
      const stage = page.getByTestId('compare-stage');
      await expect(stage.locator('iframe')).toHaveCount(3);
      await stage.locator('iframe').evaluateAll((frames) => {
        for (const frame of frames) frame.setAttribute('data-kept', '');
      });
      const initialStage = await boxOf(stage);
      const visibilityRow = page.locator('.ct-visibility');
      const initialRow = await boxOf(visibilityRow);
      const seek = page.getByRole('slider', { name: 'Seek', exact: true });
      await seek.fill('2000');
      const before = await page.getByTestId('playhead').innerText();
      await page.getByRole('button', { name: /^Playback:/ }).click({ modifiers: ['Shift'] });
      const speed = await page.getByTestId('speed-tag').innerText();
      const hide =
        width === 390
          ? page.getByTestId('phone-switch').getByRole('button', { name: 'Hide Main (baseline)', exact: true })
          : stage.getByRole('button', { name: 'Hide Main (baseline)', exact: true });
      await hideReplay(page, hide, width === 390);
      await expect(stage.locator('.ct-tile')).toHaveCount(2);
      await expect(stage.locator('iframe[data-kept]')).toHaveCount(2);
      await expect(page.getByTestId('playhead')).toHaveText(before);
      await expect(page.getByTestId('speed-tag')).toHaveText(speed);
      await expect(page.getByRole('button', { name: '2 of 3 shown' })).toHaveAttribute('title', 'Compared against Candidate');
      await expect(page.getByRole('button', { name: '2 of 3 shown' })).toBeFocused();
      if (width > 390) await expect(page.locator(`.suite-sidebar [data-replay-id="${ids[0]}"]`)).toHaveCount(0);
      expect(await boxOf(stage)).toEqual(initialStage);
      expect(await boxOf(visibilityRow)).toEqual(initialRow);
      if (width === 390) {
        const chip = page.getByRole('button', { name: 'Show Main (baseline)', exact: true });
        expect((await boxOf(chip)).height).toBeGreaterThanOrEqual(44);
        await chip.tap();
      } else await page.getByRole('button', { name: 'Show Main (baseline)', exact: true }).click();
      await expect(stage.locator('.ct-tile')).toHaveCount(3);
      await expect(stage.locator('iframe[data-kept]')).toHaveCount(2);
      expect(await boxOf(stage)).toEqual(initialStage);
      await page.getByRole('button', { name: '3 of 3 shown' }).click();
      if (width === 390) await togglePickerRow(page);
      await page.getByRole('button', { name: 'Show only Candidate', exact: true }).click();
      await expect(stage.locator('.ct-tile')).toHaveCount(1);
      await expect(stage.locator('.ct-tile')).toHaveAttribute('data-role', 'single');
      await expect(page.getByRole('checkbox', { name: 'Candidate', exact: true })).toBeDisabled();
      if (width === 390) expect(await boxOf(stage)).toEqual(initialStage);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Show all', exact: true }).click();
      await expect(stage.locator('.ct-tile')).toHaveCount(3);
      await expect(page).not.toHaveURL(/hidden=/);
      if (width === 390) expect(await boxOf(stage)).toEqual(initialStage);
    });
  });
}

test('a shared subset never downloads the hidden replay, including the run in the path', async ({ page }) => {
  const suite = uniqueId('shared-visibility');
  const ids = ['main', 'candidate', 'other'].map((name) => `${suite}-${name}`);
  await createSuite(
    page.request,
    server().origin,
    suite,
    ids.map((replayId, index) => ({ id: String(index), label: `Run ${index}`, status: 'passed', replayId })),
  );
  const hiddenRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes(`/api/replays/${ids[0]}`)) hiddenRequests.push(request.url());
  });
  await openReplay(page, `${server().origin}/s/${suite}/r/${ids[0]}?view=compare&hidden=${ids[0]},missing`);
  await expect(page.getByTestId('compare-stage').locator('.ct-tile')).toHaveCount(2);
  await expect(page.getByRole('button', { name: '2 of 3 shown' })).toBeVisible();
  expect(hiddenRequests).toEqual([]);
});
