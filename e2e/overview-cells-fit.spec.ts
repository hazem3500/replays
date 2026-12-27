import { expect, type Page, test } from '@playwright/test';

import { type Bundle, cloneBundle, COMPARE_SUITE_PROFILE, compareSuiteEnv, postBundle, serveApp, uniqueId } from './support.ts';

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
  return page.getByTestId('glance-numbers').evaluateAll((tables) =>
    tables.flatMap((table) =>
      [...table.querySelectorAll<HTMLElement>('th, td')].flatMap((cell) => {
        const box = cell.getBoundingClientRect();
        const right = box.right - Number.parseFloat(getComputedStyle(cell).paddingRight);
        const texts = [...cell.querySelectorAll<HTMLElement>('.gl-now, .gl-of, .gl-final, .gl-delta, .ct-name, .gl-label > span')];
        const cut = texts.filter((text) => {
          if (getComputedStyle(text).display === 'none') return false;
          return text.getBoundingClientRect().right > right + 0.5 || text.scrollWidth > text.clientWidth + 0.5;
        });
        const spills = cell.scrollWidth > cell.clientWidth + 0.5;
        return spills || cut.length ? [`${cell.textContent?.trim()} (${Math.round(box.width)} px)`] : [];
      }),
    ),
  );
}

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
      const label = index ? `#1078${index}, beta off` : 'main';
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
    await page.goto(`${base}/s/${suite}`);
    await page.getByTestId('overview-tab').click();
    await expect(page.getByTestId('glance-number').first()).toBeVisible();
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      // why: the fit is measured after the resize settles; a poll waits for it without a fixed sleep.
      await expect.poll(() => clipped(page), { message: `at ${width} px` }).toEqual([]);
    }
  });
}
