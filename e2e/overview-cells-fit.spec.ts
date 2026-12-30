import { expect, type Page, test } from '@playwright/test';

import {
  type Bundle,
  cloneBundle,
  COMPARE_SUITE_PROFILE,
  compareSuiteEnv,
  gotoHydrated,
  postBundle,
  serveApp,
  uniqueId,
} from './support.ts';

const server = serveApp(compareSuiteEnv);

/** Request counts and failures per recording: four digits, a recording with none, and changes as wide as they get. */
const RECORDINGS = [
  { requests: 1147, failed: 11, errors: 1234 },
  { requests: 977, failed: 7, errors: 0 },
  { requests: 0, failed: 0, errors: 0 },
  { requests: 1888, failed: 488, errors: 9 },
];

const WIDTHS = [390, 1024, 1440, 2200];

function withCounts(bundle: Bundle, { requests, failed, errors }: (typeof RECORDINGS)[number]): Bundle {
  const template = bundle.network?.[0] ?? {};
  const span = 8_000;
  return {
    ...bundle,
    network: Array.from({ length: requests }, (_, index) => ({
      ...template,
      id: `request-${index}`,
      at: Math.round((index / Math.max(1, requests)) * span),
      status: index < failed ? 500 : 200,
    })),
    console: Array.from({ length: errors }, (_, index) => ({
      at: Math.round((index / Math.max(1, errors)) * span),
      level: 'error',
      message: `Failure ${index}`,
    })),
  };
}

/** Every number, label and name in the Overview's table that runs past its cell, or is cut short inside it. */
async function clipped(page: Page) {
  return page.locator('[data-testid="glance-numbers"] :is(th, td)').evaluateAll((cells) => {
    const found: string[] = [];
    for (const cell of cells) {
      const box = cell.getBoundingClientRect();
      const right = box.right - Number.parseFloat(getComputedStyle(cell).paddingRight);
      let cut = cell.scrollWidth > cell.clientWidth + 0.5;
      for (const text of cell.querySelectorAll<HTMLElement>('.gl-now, .gl-of, .gl-final, .gl-delta, .ct-name, .gl-label > span')) {
        if (getComputedStyle(text).display === 'none') continue;
        // why: a recording's name ends in an ellipsis when its column is narrow, and its title holds the whole name.
        const named = text.matches('.ct-name');
        if (named && !text.title) cut = true;
        if (text.getBoundingClientRect().right > right + 0.5 || (!named && text.scrollWidth > text.clientWidth + 0.5)) cut = true;
      }
      if (cut) found.push(`${cell.textContent?.trim()} (${Math.round(box.width)} px)`);
    }
    return found;
  });
}

/** Number and step rows that sit below the bottom of a panel that does not scroll, where nobody could reach them. */
async function belowPanel(page: Page) {
  return page.getByTestId('overview-panel').evaluate((panel) => {
    if (panel.hasAttribute('data-scrolls')) return [];
    const bottom = panel.getBoundingClientRect().bottom - Number.parseFloat(getComputedStyle(panel).paddingBottom);
    const found: string[] = [];
    for (const row of panel.querySelectorAll<HTMLElement>('[data-testid="glance-number"], [data-testid="glance-steps"] li')) {
      if (row.getBoundingClientRect().bottom > bottom + 0.5) found.push(row.textContent?.trim() ?? '');
    }
    return found;
  });
}

test('does not fit the table to text inside a shortened recording name', async ({ page }) => {
  const base = server().origin;
  const suite = uniqueId('name-fit');
  const put = async (path: string, data: unknown) => expect((await page.request.put(`${base}/api/${path}`, { data })).ok()).toBe(true);
  await put(`suites/${suite}`, {
    version: 1,
    id: suite,
    title: 'Name fit',
    createdAt: new Date().toISOString(),
    profile: COMPARE_SUITE_PROFILE,
    baseline: 'main',
  });
  for (const index of [0, 1, 2, 3]) {
    const run = `run-${index + 1}`;
    // why: the column is named after the target, so a long target is what gets shortened.
    const label = index ? `Dark mode ${index}` : 'main';
    await put(`suites/${suite}/runs/${run}`, {
      id: run,
      sequence: index + 1,
      label,
      group: 'reload',
      target: index ? `dark-mode-keyboard-focus-with-a-very-long-suffix-${index}` : 'main',
      status: 'passed',
      startedAt: new Date().toISOString(),
    });
    const bundle = await cloneBundle(page.request, base, 'demo-shop', `${suite}-${run}`, label);
    // why: small counts fit their columns, so any escalation of the fit would come from the shortened name alone.
    await postBundle(page.request, base, {
      ...withCounts(bundle, { requests: 8, failed: 1, errors: 0 }),
      suiteRun: { suiteId: suite, runId: run },
    });
  }
  await page.setViewportSize({ width: 1024, height: 900 });
  await gotoHydrated(page, `${base}/s/${suite}`);
  await page.getByTestId('overview-tab').click();
  const table = page.getByTestId('glance-numbers');
  await expect(table.locator('.ct-name[title^="dark-mode-keyboard-focus-with-a-very-long-suffix-1"]')).toBeVisible();
  await expect.poll(() => table.locator('.ct-name[title^="dark-mode"]').first().textContent()).toContain('…');
  await expect.poll(() => table.getAttribute('data-fit')).toBe('');
});

for (const count of [2, 3, 4]) {
  test(`with ${count} recordings, every Overview number is whole at every width`, async ({ page }) => {
    const base = server().origin;
    const suite = uniqueId('fit');
    const put = async (path: string, data: unknown) => expect((await page.request.put(`${base}/api/${path}`, { data })).ok()).toBe(true);
    await put(`suites/${suite}`, {
      version: 1,
      id: suite,
      title: 'Fit',
      createdAt: new Date().toISOString(),
      profile: COMPARE_SUITE_PROFILE,
      baseline: 'main',
    });
    for (const [index, counts] of RECORDINGS.slice(0, count).entries()) {
      const run = `run-${index + 1}`;
      // why: a name with no place to break must end in an ellipsis, not run on and push every column to its smallest fit.
      const label = index === 3 ? 'reload_before_optimization' : index ? `#1078${index}, beta off` : 'main';
      await put(`suites/${suite}/runs/${run}`, {
        id: run,
        sequence: index + 1,
        label,
        group: 'reload',
        target: index ? `pr-${index}` : 'main',
        status: 'passed',
        startedAt: new Date().toISOString(),
      });
      const bundle = await cloneBundle(page.request, base, 'demo-shop', `${suite}-${run}`, label);
      await postBundle(page.request, base, { ...withCounts(bundle, counts), suiteRun: { suiteId: suite, runId: run } });
    }
    await gotoHydrated(page, `${base}/s/${suite}`);
    await page.getByTestId('overview-tab').click();
    await expect(page.getByTestId('glance-number').first()).toBeVisible();
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      // why: the fit is measured after the resize settles; a poll waits for it without a fixed sleep.
      await expect.poll(() => clipped(page), { message: `at ${width} px` }).toEqual([]);
    }
    await page.setViewportSize({ width: 1024, height: 520 });
    await expect.poll(() => belowPanel(page), { message: 'in a short panel' }).toEqual([]);
  });
}
