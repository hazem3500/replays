import { expect, test } from '@playwright/test';

import { boxOf, cloneBundle, openReplay, postBundle, serveApp, uniqueId } from './support.ts';

const server = serveApp();

const REQUESTS = 400;

/** A recording whose Network list is far longer than a column can show. */
async function longRecording(request: Parameters<typeof cloneBundle>[0], id: string) {
  const bundle = await cloneBundle(request, server().origin, 'demo-shop', id);
  const duration = Number(bundle.meta.duration);
  bundle.network = Array.from({ length: REQUESTS }, (_, index) => ({
    id: `poll-${index}`,
    at: Math.round((index * duration) / REQUESTS),
    duration: 20,
    method: 'GET',
    url: `https://shop.test/api/poll?n=${index}`,
    status: 200,
    statusText: 'OK',
    requestHeaders: [],
    responseHeaders: [],
  }));
  await postBundle(request, server().origin, bundle);
}

// why: stacked columns had no height of their own, so each list grew to every row and stopped following the playhead.
for (const width of [390, 1000]) {
  test(`stacked compare columns stay their own windowed, following scrollers at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const first = uniqueId('stacked-a');
    const second = uniqueId('stacked-b');
    await longRecording(page.request, first);
    await longRecording(page.request, second);
    await openReplay(page, `${server().origin}/r/${first}?with=${second}&layout=grid`);
    await page.getByRole('tab', { name: /^Network/ }).click();
    const columns = page.getByTestId('split-column');
    await expect(columns).toHaveCount(2);
    for (const column of await columns.all()) {
      const scroller = column.locator('.table-scroll');
      const frame = await boxOf(scroller);
      expect(frame.height).toBeLessThan(600);
      expect(await column.locator('[data-request-id]').count()).toBeLessThan(80);
      expect(await scroller.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    }
    const seek = await boxOf(page.getByRole('slider', { name: 'Seek' }));
    await page.mouse.click(seek.x + seek.width * 0.8, seek.y + seek.height / 2);
    for (const column of await columns.all()) {
      const scroller = column.locator('.table-scroll');
      await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(1000);
      const frame = await boxOf(scroller);
      const now = await boxOf(column.locator('.now-divider'));
      expect(now.y).toBeGreaterThanOrEqual(frame.y);
      expect(now.y).toBeLessThanOrEqual(frame.y + frame.height);
    }
  });
}
