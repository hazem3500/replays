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

/** Per column: its longest request path and its box, how far the column reaches, and how many paths collapsed to nothing. */
function pathReports(columns: Element[]) {
  const reports = [];
  for (const column of columns) {
    const own = column.getBoundingClientRect();
    const report = { text: '', width: 0, right: 0, columnRight: own.right, column: own.width, collapsed: 0 };
    for (const path of column.querySelectorAll('.np-row:not(.np-head) .np-path')) {
      const box = path.getBoundingClientRect();
      const text = path.textContent?.trim() ?? '';
      if (box.width === 0) report.collapsed += 1;
      if (text.length > report.text.length) Object.assign(report, { text, width: box.width, right: box.right });
    }
    reports.push(report);
  }
  return reports;
}

/** Per Overview step row: its title's room and whether it is cut, whether it stays in its row, and which kind of time shows. */
function stepReports(items: Element[]) {
  const reports = [];
  for (const item of items) {
    const button = item.querySelector('button')?.getBoundingClientRect();
    const title = item.querySelector('.gl-step-title');
    const box = title?.getBoundingClientRect();
    const shown = (selector: string) =>
      [...item.querySelectorAll(selector)].filter((element) => element.getBoundingClientRect().width > 0).length;
    reports.push({
      text: title?.textContent ?? '',
      width: box?.width ?? 0,
      cut: title ? title.scrollWidth - title.clientWidth : 0,
      inside: box !== undefined && button !== undefined && box.left >= button.left - 0.5 && box.right <= button.right + 0.5,
      strips: shown('.gl-times'),
      singles: shown('.gl-time-one'),
    });
  }
  return reports;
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
      const paths = await page.getByTestId('split-column').evaluateAll(pathReports);
      for (const path of paths) {
        expect(path.text).toContain('/');
        expect(path.width).toBeGreaterThanOrEqual(60);
        expect(path.right).toBeLessThanOrEqual(path.columnRight + 0.5);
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

for (const width of WIDTHS) {
  test(`the Overview rows of nine replays at ${width} px keep each step title in view and no wider than the panel`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(await compareOf(page, NAMES, 'uneven'));
    await page.getByTestId('overview-tab').click();
    const steps = page.getByTestId('glance-steps');
    await expect(steps).toBeVisible();
    const rows = await steps.locator('li').evaluateAll(stepReports);
    const reach = await steps.evaluate((element) => ({
      right: element.getBoundingClientRect().right,
      wide: element.scrollWidth - element.clientWidth,
    }));
    const widest = await steps
      .locator('li button')
      .evaluateAll((buttons) => Math.max(...buttons.map((button) => button.scrollWidth - button.clientWidth)));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.width, `${row.text} has room`).toBeGreaterThanOrEqual(90);
      expect(row.inside, `${row.text} stays inside its row`).toBe(true);
      expect(row.strips + row.singles, `${row.text} shows one kind of time`).toBe(1);
    }
    if (width < 600)
      for (const row of rows) {
        expect(row.strips, `${row.text} has no strip of nine times`).toBe(0);
        expect(row.cut, `${row.text} is not clipped`).toBeLessThanOrEqual(0);
      }
    expect(widest).toBeLessThanOrEqual(0);
    expect(reach.wide).toBeLessThanOrEqual(0);
    expect(reach.right).toBeLessThanOrEqual(width);
  });
}

/** The answer row's headline cut, how far the row overflows, and every child's box, as the panel lays them out. */
function answerReport(row: Element) {
  const title = row.querySelector('.gl-title');
  const inside = row.getBoundingClientRect();
  const children = [...row.children].map((child) => {
    const { left, right, top, bottom } = child.getBoundingClientRect();
    return { left, right, top, bottom, text: child.textContent?.trim() ?? '' };
  });
  return {
    titleText: title?.textContent ?? '',
    titleCut: title ? Math.max(title.scrollWidth - title.clientWidth, title.scrollHeight - title.clientHeight) : 1,
    rowCut: row.scrollWidth - row.clientWidth,
    past: Math.max(...children.map((child) => child.right - inside.right)),
    children,
  };
}

for (const width of WIDTHS) {
  test(`the Overview answer row of nine replays at ${width} px keeps its headline whole and counts the results in it`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(await compareOf(page, NAMES, 'uneven'));
    await page.getByTestId('overview-tab').click();
    const answer = page.getByTestId('overview-verdict');
    await expect(answer).toBeVisible();
    const report = await answer.evaluate(answerReport);
    expect(report.titleText.length).toBeGreaterThan(0);
    expect(report.titleCut, 'the headline is not truncated').toBeLessThanOrEqual(0);
    expect(report.rowCut, 'the row does not overflow').toBeLessThanOrEqual(0);
    expect(report.past).toBeLessThanOrEqual(0.5);
    expect(colliding(report.children), 'nothing covers the Details button or each other').toEqual([]);
    await expect(page.getByTestId('glance-other-result')).toHaveCount(0);
    await expect(page.getByTestId('glance-summary')).toHaveCount(0);
    await expect(answer.locator('.gl-pill')).toHaveText('Mixed');
    await expect(answer.locator('.gl-title')).toContainText(/^\d+ of 9 replays have failed requests/);
    const lines = ((await answer.locator('.gl-title').getAttribute('title')) ?? '').split('\n');
    expect(lines).toHaveLength(NAMES.length);
    for (const name of NAMES) expect(lines.some((line) => line.startsWith(`${name}: `))).toBe(true);
    for (const line of lines) expect(line).toMatch(/: (Pass|\d+ failed)/);
    await expect(answer.locator('.gl-title')).not.toContainText('No failed requests');
  });
}

for (const width of WIDTHS.filter((each) => each > 600)) {
  test(`the compare stage tiles at ${width} px show a name of at least six characters or only a swatch with the name as its title`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(await compareOf(page, NAMES, 'uneven'));
    await page.getByTestId('overview-tab').click();
    const labels = page.locator('.ct-tile .ct-label .ct-identity');
    await expect(labels.first()).toBeAttached();
    const reports = await labels.evaluateAll((identities) =>
      identities.map((identity) => {
        const name = identity.querySelector('.ct-name');
        const text = name?.textContent ?? '';
        const visible =
          name && name.scrollWidth > name.clientWidth ? Math.floor((text.length * name.clientWidth) / name.scrollWidth) : text.length;
        return { swatchOnly: identity.hasAttribute('data-swatch-only'), title: identity.getAttribute('title'), text, visible };
      }),
    );
    for (const report of reports) {
      if (report.swatchOnly) expect(NAMES).toContain(report.title);
      else expect(report.visible, `${report.text} shows enough of its name`).toBeGreaterThanOrEqual(Math.min(6, report.text.length));
    }
  });
}

test('the Overview answer row keeps a result pill for each of three replays at full width', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto(await compareOf(page, NAMES.slice(0, 3), 'uneven'));
  await page.getByTestId('overview-tab').click();
  const answer = page.getByTestId('overview-verdict');
  const report = await answer.evaluate(answerReport);
  expect(report.titleCut).toBeLessThanOrEqual(0);
  expect(colliding(report.children)).toEqual([]);
  const others = page.getByTestId('glance-other-result');
  expect(await others.count()).toBeGreaterThan(0);
  for (const title of await others.evaluateAll((pills) => pills.map((pill) => pill.getAttribute('title') ?? ''))) {
    expect(NAMES.some((name) => title.startsWith(`${name}: `))).toBe(true);
  }
  for (const pill of await others.evaluateAll((pills) => pills.map((element) => element.scrollWidth - element.clientWidth))) {
    expect(pill).toBeLessThanOrEqual(0);
  }
});

test('Network of nine replays at 1440 px fades the edge that has more columns and shows both once scrolled in', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(await compareOf(page, NAMES));
  await openTab(page, 'Network');
  const frame = page.getByRole('tabpanel', { name: /^Network/ }).getByTestId('split-scroll-frame');
  await expect(frame).toHaveAttribute('data-edges', 'end');
  const scroller = page.getByRole('tabpanel', { name: /^Network/ }).getByTestId('split-scroll');
  await scroller.evaluate((element) => element.scrollTo({ left: 200 }));
  await expect(frame).toHaveAttribute('data-edges', 'both');
  await scroller.evaluate((element) => element.scrollTo({ left: element.scrollWidth }));
  await expect(frame).toHaveAttribute('data-edges', 'start');
});
