import { expect, test } from '@playwright/test';

import { createSuite, openReplay, serveApp, uniqueId } from './support.ts';

const server = serveApp();

for (const width of [1440, 390]) {
  test(`hides and restores suite replays without replacing the players that stay at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const suite = uniqueId('visibility');
    const ids = ['main', 'candidate', 'other'].map((name) => `${suite}-${name}`);
    await createSuite(
      page.request,
      server().origin,
      suite,
      ids.map((replayId, index) => ({
        id: String(index),
        label: ['Main', 'Candidate', 'Other'][index]!,
        target: ['Main', 'Candidate', 'Other'][index]!,
        group: 'Checkout',
        status: 'passed',
        replayId,
      })),
      undefined,
      { baseline: 'Main' },
    );
    await openReplay(page, `${server().origin}/s/${suite}/r/${ids[0]}?view=compare`);
    const stage = page.getByTestId('compare-stage');
    await expect(stage.locator('iframe')).toHaveCount(3);
    await stage.locator('iframe').evaluateAll((frames) => frames.forEach((frame) => frame.setAttribute('data-kept', '')));
    const seek = page.getByRole('slider', { name: 'Seek', exact: true });
    await seek.fill('2000');
    const before = await page.getByTestId('playhead').textContent();
    await page.getByRole('button', { name: /^Playback:/ }).click({ modifiers: ['Shift'] });
    const speed = await page.getByTestId('speed-tag').textContent();
    const hide =
      width === 390
        ? page.getByTestId('phone-switch').getByRole('button', { name: 'Hide Main (baseline)', exact: true })
        : stage.getByRole('button', { name: 'Hide Main (baseline)', exact: true });
    await hide.focus();
    await hide.press('Enter');
    await expect(stage.locator('.ct-tile')).toHaveCount(2);
    await expect(stage.locator('iframe[data-kept]')).toHaveCount(2);
    await expect(page.getByTestId('playhead')).toHaveText(before!);
    await expect(page.getByTestId('speed-tag')).toHaveText(speed!);
    await expect(page.locator('.ct-visibility')).toContainText('Compared against Candidate');
    await expect(page.getByRole('button', { name: '2 of 3 shown' })).toBeFocused();
    if (width > 390) await expect(page.locator(`.suite-sidebar [data-replay-id="${ids[0]}"]`)).toHaveCount(0);
    await page.getByRole('button', { name: 'Show Main (baseline)', exact: true }).click();
    await expect(stage.locator('.ct-tile')).toHaveCount(3);
    await expect(stage.locator('iframe[data-kept]')).toHaveCount(2);
    await page.getByRole('button', { name: '3 of 3 shown' }).click();
    await page.getByRole('button', { name: 'Show only Candidate', exact: true }).click();
    await expect(stage.locator('.ct-tile')).toHaveCount(1);
    await expect(stage.locator('.ct-tile')).toHaveAttribute('data-role', 'single');
    await expect(page.getByRole('checkbox', { name: 'Candidate', exact: true })).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Show all', exact: true }).click();
    await expect(stage.locator('.ct-tile')).toHaveCount(3);
    await expect(page).not.toHaveURL(/hidden=/);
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
