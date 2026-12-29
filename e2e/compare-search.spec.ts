import { expect, test } from '@playwright/test';

import { boxOf, createSuite, openReplay, origin, serveApp, uniqueId } from './support.ts';

const server = serveApp();

const url = () => `${origin()}/r/demo-shop?with=human-demo&layout=grid`;

// why: catches a hidden column still contributing results, a toolbar changing height at one visible replay, or restored unfiltered data.
for (const width of [1280, 390]) {
  test(`hidden replays stay out of shared search until restored at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const suite = uniqueId('search-visibility');
    await createSuite(
      page.request,
      server().origin,
      suite,
      ['Main', 'Candidate', 'Other'].map((label, index) => ({
        id: String(index),
        label,
        status: 'passed',
        replayId: `${suite}-${index}`,
      })),
    );
    await openReplay(page, `${server().origin}/s/${suite}/r/${suite}-0?view=compare`);
    await page.getByRole('tab', { name: /^Network/ }).click();
    const stage = page.getByTestId('compare-stage');
    const initialStage = await boxOf(stage);
    const search = page.getByRole('searchbox', { name: 'Search requests', exact: true });
    const initialSearch = await boxOf(search);
    await page.getByRole('button', { name: '3 of 3 shown' }).click();
    await page.getByRole('button', { name: 'Show only Main', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('split-column')).toHaveCount(1);
    expect(await boxOf(stage)).toEqual(initialStage);
    expect(await boxOf(search)).toEqual(initialSearch);
    const hiddenRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes(`/api/replays/${suite}-1`) || request.url().includes(`/api/replays/${suite}-2`))
        hiddenRequests.push(request.url());
    });
    await page.reload();
    await page.getByRole('tab', { name: /^Network/ }).click();
    await expect(search).toBeVisible();
    await search.fill('coupon');
    await expect(page.locator('.compare-result-count')).toHaveText(['1 of 8 requests']);
    await expect(page.getByTestId('network-status-all')).toContainText('8');
    expect(hiddenRequests).toEqual([]);
    if (width === 390) {
      for (const control of await page.locator('.comparison-controls button, .comparison-controls input').all()) {
        const box = await boxOf(control);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
      }
    }
    await page.getByRole('button', { name: 'Show Candidate', exact: true }).click();
    await expect(page.getByTestId('split-column')).toHaveCount(2);
    await expect(search).toHaveValue('coupon');
    await expect(page.locator('.compare-result-count')).toHaveText(['1 of 8 requests', '1 of 8 requests']);
    await expect(page.getByTestId('network-status-all')).toContainText('16');
    expect(await boxOf(stage)).toEqual(initialStage);
    expect(await boxOf(search)).toEqual(initialSearch);
  });
}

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
    await expect(page).not.toHaveURL(/preflight/);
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
  await page.getByRole('button', { name: 'Hide preflight', exact: true }).click();
  await page.getByRole('radio', { name: 'Single', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Search requests', exact: true })).toHaveValue('coupon');
  await expect(page.getByTestId('network-status-failed')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Hide preflight', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('radio', { name: 'Grid', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Search requests', exact: true })).toHaveValue('coupon');
  await expect(page.locator('.compare-result-count').first()).toHaveText('1 of 8 requests');
});

// why: Back during the typing pause was undone when the waiting write fired onto the page Back had just opened.
test('Back during the typing pause keeps the page it opened, not the abandoned text', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const suite = uniqueId('search-back');
  await createSuite(
    page.request,
    server().origin,
    suite,
    ['Main', 'Candidate'].map((label, index) => ({
      id: String(index),
      label,
      target: label,
      group: 'Checkout',
      status: 'passed',
      replayId: `${suite}-${label.toLowerCase()}`,
    })),
    undefined,
    { baseline: 'Main' },
  );
  await openReplay(page, `${server().origin}/s/${suite}/r/${suite}-main?view=compare`);
  await page.getByRole('tab', { name: /^Network/ }).click();
  const search = page.getByRole('searchbox', { name: 'Search requests', exact: true });
  await search.fill('first');
  await expect(page).toHaveURL(/filters=.*first/);
  await page.getByTestId('compare-stage').getByRole('button', { name: 'Hide Main (baseline)', exact: true }).click();
  await expect(page).toHaveURL(/hidden=/);
  await page.waitForTimeout(400);
  // why: one task, so the typing pause is certain to still be open when Back arrives: the first key writes at once and the second waits.
  await search.evaluate((input: HTMLInputElement) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    for (const text of ['firstA', 'firstAB']) {
      set.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    history.back();
  });
  await expect(page).not.toHaveURL(/hidden=/);
  await expect(search).toHaveValue('first');
  await page.waitForTimeout(600);
  await expect(page).not.toHaveURL(/firstA/);
  await expect(search).toHaveValue('first');
});
