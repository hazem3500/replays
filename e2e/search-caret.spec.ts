import { expect, type Locator, type Page, test } from '@playwright/test';

import { openReplay, origin } from './support.ts';

const TEXT = 'checkout-api';

/** Real keystrokes in the middle of the text: a field given its value late loses the caret to the end. */
async function typeMidText(page: Page, box: Locator) {
  await box.pressSequentially(TEXT, { delay: 20 });
  await expect(box).toHaveValue(TEXT);
  await box.press('Home');
  for (let step = 0; step < 3; step += 1) await box.press('ArrowRight');
  await page.keyboard.type('ZQ', { delay: 60 });
  await expect(box).toHaveValue('cheZQckout-api');
  expect(await box.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([5, 5]);
  // why: the link catches up after the typing rests; its echo must not move the caret either.
  await expect(page).toHaveURL(/filters=.*cheZQckout/);
  await expect(box).toHaveValue('cheZQckout-api');
  expect(await box.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([5, 5]);
}

test('Network search keeps the caret where it was typed in a single replay', async ({ page }) => {
  await openReplay(page, `${origin()}/r/demo-shop`);
  await page.getByRole('tab', { name: /^Network/ }).click();
  await page.getByTestId('network-search-toggle').click();
  await typeMidText(page, page.getByRole('searchbox', { name: 'Search requests', exact: true }));
});

test('Console search keeps the caret where it was typed in a single replay', async ({ page }) => {
  await openReplay(page, `${origin()}/r/demo-shop`);
  await page.getByRole('tab', { name: /^Console/ }).click();
  await page.getByTestId('console-search-toggle').click();
  await typeMidText(page, page.getByRole('searchbox', { name: 'Search messages', exact: true }));
});

for (const [tab, name] of [
  ['Network', 'Search requests'],
  ['Console', 'Search messages'],
] as const) {
  test(`the shared ${tab} search keeps the caret where it was typed when replays are compared`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openReplay(page, `${origin()}/r/demo-shop?with=human-demo&layout=grid`);
    await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
    await typeMidText(page, page.getByRole('searchbox', { name, exact: true }));
  });
}
