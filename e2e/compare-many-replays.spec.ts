import { expect, type Locator, type Page, test } from '@playwright/test';

import { type Bundle, cloneBundle, COMPARE_SUITE_PROFILE, compareSuiteEnv, postBundle, serveApp, uniqueId } from './support.ts';

const server = serveApp(compareSuiteEnv);

const NAMES = [
  'main',
  'Default focus Escape and hover',
  'Resizable tooltip escapes scroll box',
  'Edited Text button and toggle state',
  'As Link uses Flow Link and focus',
  'With Content panel stays hidden',
  'Dark mode As Link readable',
  'Dark mode Default keyboard focus',
  'Dark mode Deep background',
];
const WIDTHS = [1440, 1024, 390];
type Variant = 'clean' | 'favicon' | 'uneven';

/** A recording of the sample shop with no failed request and no console error, then what `variant` adds to it. */
function shaped(bundle: Bundle, index: number, variant: Variant): Bundle {
  const network = (bundle.network ?? []).map((row) => ({ ...row, status: 200, statusText: 'OK' }));
  const template = network[0] ?? {};
  const missing = (id: string, path: string, at: number) => ({
    ...template,
    id,
    at,
    method: 'GET',
    url: `http://127.0.0.1:4173${path}`,
    status: 404,
    statusText: 'Not Found',
  });
  const extra: Array<Record<string, unknown>> = [];
  if (variant === 'favicon' && index === 0) extra.push(missing('request-favicon', '/favicon.ico', 120));
  if (variant === 'uneven')
    for (let at = 0; at < index % 3; at += 1) extra.push(missing(`request-broken-${at}`, `/api/broken-${at}`, 300 + at));
  return { ...bundle, network: [...network, ...extra], console: [] };
}

async function compareOf(page: Page, names: readonly string[], variant: Variant = 'clean') {
  const base = server().origin;
  const suite = uniqueId('many');
  const put = async (path: string, data: unknown) => expect((await page.request.put(`${base}/api/${path}`, { data })).ok()).toBe(true);
  await put(`suites/${suite}`, {
    version: 1,
    id: suite,
    title: 'Many',
    createdAt: new Date().toISOString(),
    profile: COMPARE_SUITE_PROFILE,
  });
  for (const [index, name] of names.entries()) {
    const run = `run-${index + 1}`;
    await put(`suites/${suite}/runs/${run}`, {
      id: run,
      sequence: index + 1,
      label: name,
      group: 'tooltip',
      target: name,
      status: 'passed',
      startedAt: new Date().toISOString(),
    });
    const bundle = await cloneBundle(page.request, base, 'demo-shop', `${suite}-${run}`, name);
    await postBundle(page.request, base, { ...shaped(bundle, index, variant), suiteRun: { suiteId: suite, runId: run } });
  }
  return `${base}/s/${suite}`;
}

const boxes = (locator: Locator) =>
  locator.evaluateAll((elements) =>
    elements.map((element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return { left, right, top, bottom, text: element.textContent?.trim() ?? '' };
    }),
  );

type Box = Awaited<ReturnType<typeof boxes>>[number];

const overlaps = (a: Box, b: Box) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

/** The pairs of boxes that cover each other. */
function colliding(all: readonly Box[]) {
  const found: string[] = [];
  for (const [index, a] of all.entries()) for (const b of all.slice(index + 1)) if (overlaps(a, b)) found.push(`${a.text} / ${b.text}`);
  return found;
}

async function openTab(page: Page, name: string) {
  await page.getByRole('tab', { name, exact: false }).first().click();
}

async function expectColumnNames(page: Page, names: readonly string[]) {
  const heads = page.locator('[data-testid="split-column"] .split-column-head');
  await expect(heads).toHaveCount(names.length);
  const titles = await heads.locator('.ct-name').evaluateAll((elements) => elements.map((element) => element.getAttribute('title')));
  expect(titles).toEqual(names);
  expect(colliding(await boxes(heads.locator('.ct-identity')))).toEqual([]);
  const inside = await page.getByTestId('split-column').evaluateAll((columns) =>
    columns.every((column) => {
      const head = column.querySelector('.split-column-head .ct-identity')?.getBoundingClientRect();
      const own = column.getBoundingClientRect();
      return head !== undefined && head.left >= own.left - 0.5 && head.right <= own.right + 0.5;
    }),
  );
  expect(inside, 'every name ends inside its own column').toBe(true);
}

for (const count of [2, 4, 9]) {
  for (const width of count === 9 ? WIDTHS : [1440]) {
    test(`Network with ${count} replays at ${width} px keeps its headers apart and every request path visible`, async ({ page }) => {
      const names = NAMES.slice(0, count);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(await compareOf(page, names));
      await openTab(page, 'Network');
      await expectColumnNames(page, names);
      const rows = page.locator('[data-testid="split-column"] .np-row:not(.np-head)');
      await expect(rows.first()).toBeVisible();
      // why: the sample's first request is the page itself, whose path is only "/"; the longest path shows whether room is left.
      const paths = await page.getByTestId('split-column').evaluateAll((columns) =>
        columns.map((column) => {
          const own = column.getBoundingClientRect();
          const all = [...column.querySelectorAll('.np-row:not(.np-head) .np-path')];
          const longest = all.toSorted((a, b) => (b.textContent?.length ?? 0) - (a.textContent?.length ?? 0))[0];
          const box = longest?.getBoundingClientRect();
          return {
            text: longest?.textContent?.trim() ?? '',
            width: box?.width ?? 0,
            inside: box !== undefined && box.right <= own.right + 0.5,
            column: own.width,
            collapsed: all.filter((path) => path.getBoundingClientRect().width === 0).length,
          };
        }),
      );
      for (const path of paths) {
        expect(path.text).toContain('/');
        expect(path.width).toBeGreaterThanOrEqual(60);
        expect(path.inside).toBe(true);
        expect(path.collapsed).toBe(0);
      }
      if (width > 1080) for (const path of paths) expect(path.column).toBeGreaterThanOrEqual(319);
      const headerCells = page.locator('[data-testid="split-column"] .np-head > [role="columnheader"]');
      for (const column of await page.getByTestId('split-column').all())
        expect(colliding(await boxes(column.locator('.np-head > [role="columnheader"]:visible')))).toEqual([]);
      expect(await headerCells.count()).toBeGreaterThan(0);
    });
  }
}

for (const width of WIDTHS) {
  for (const tab of ['Performance', 'Console']) {
    test(`${tab} with nine replays at ${width} px keeps each name on its own column`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(await compareOf(page, NAMES));
      await openTab(page, tab);
      await expectColumnNames(page, NAMES);
      const wide = await page
        .getByTestId('split-column')
        .evaluateAll((columns) => columns.map((column) => column.getBoundingClientRect().width));
      if (width > 1080) for (const each of wide) expect(each).toBeGreaterThanOrEqual(319);
    });
  }
}

for (const width of WIDTHS) {
  test(`the Overview of nine replays at ${width} px shortens names inside their columns and keeps the whole name as a title`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(await compareOf(page, NAMES, 'uneven'));
    await page.getByTestId('overview-tab').click();
    const heads = page.locator('[data-testid="glance-numbers"] th.gl-col').first().locator('xpath=ancestor::table').locator('th.gl-col');
    await expect(heads).toHaveCount(NAMES.length);
    const titles = await heads.locator('.ct-name').evaluateAll((elements) => elements.map((element) => element.getAttribute('title')));
    expect(titles).toEqual(NAMES);
    expect(colliding(await boxes(heads.locator('.ct-identity')))).toEqual([]);
    const outside = await heads.evaluateAll(
      (cells) =>
        cells.filter((cell) => {
          const name = cell.querySelector('.ct-name')?.getBoundingClientRect();
          return !name || name.right > cell.getBoundingClientRect().right + 0.5;
        }).length,
    );
    expect(outside).toBe(0);
    const spoken = await heads.evaluateAll((cells) => cells.map((cell) => cell.textContent ?? ''));
    for (const [index, name] of NAMES.entries()) expect(spoken[index]).toContain(name);
  });

  test(`the Overview at ${width} px counts nothing when nothing failed and no spec names a number`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(await compareOf(page, NAMES));
    await page.getByTestId('overview-tab').click();
    await expect(page.getByTestId('overview-panel')).toBeVisible();
    await expect(page.getByTestId('glance-number')).toHaveCount(0);
    await expect(page.getByTestId('overview-panel').getByText('Requests', { exact: true })).toHaveCount(0);
  });

  test(`a lone favicon 404 at ${width} px is neither a number nor a place to look in the Overview`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(await compareOf(page, NAMES, 'favicon'));
    await page.getByTestId('overview-tab').click();
    await expect(page.getByTestId('overview-panel')).toBeVisible();
    await expect(page.getByTestId('glance-number')).toHaveCount(0);
    await expect(page.getByTestId('overview-panel')).not.toContainText('favicon');
  });

  test(`failed requests that differ between replays are one Overview row at ${width} px, not a singular and a plural one`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(await compareOf(page, NAMES, 'uneven'));
    await page.getByTestId('overview-tab').click();
    await expect(page.getByTestId('glance-number').first()).toBeVisible();
    const labels = await page.getByTestId('glance-number').locator('.gl-label > span:first-child').allTextContents();
    expect(labels).toEqual(['Failed requests']);
  });
}
