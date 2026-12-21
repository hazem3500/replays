import { expect, test } from '@playwright/test';

import { cloneBundle, openReplay, postBundle, serveApp, uniqueId } from './support.ts';

const server = serveApp();

test('the now line sits between rows, never through a tall one, while it plays and messages wrap', async ({ page }) => {
  const id = uniqueId('now-rows');
  const bundle = await cloneBundle(page.request, server().origin, 'demo-shop', id, 'Now line rows');
  bundle.console = Array.from({ length: 30 }, (_, index) => ({
    at: 100 + index * 200,
    level: 'log',
    message: index % 3 === 0 ? `Line ${index}\nsecond line\nthird line` : `Tick ${index}`,
    url: 'https://shop.test/',
  }));
  await postBundle(page.request, server().origin, bundle);
  for (const size of [
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await openReplay(page, `${server().origin}/r/${id}?t=3`);
    await page.getByRole('tab', { name: /^Console/ }).click();
    const list = page.getByTestId('console-list');
    const line = list.locator('.now-divider');
    await expect(line).toBeAttached();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    const worst = await list.evaluate(async (element) => {
      const origin = () => element.getBoundingClientRect().top - element.scrollTop;
      const edgesEver = new Set<number>();
      const lines: number[] = [];
      for (let frame = 0; frame < 240; frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const divider = element.querySelector('.now-divider');
        for (const row of element.querySelectorAll('[role="row"][aria-rowindex]')) {
          if (Number(row.getAttribute('aria-rowindex')) < 2) continue;
          const box = row.getBoundingClientRect();
          edgesEver.add(Math.round(box.top - origin()));
          edgesEver.add(Math.round(box.bottom - origin()));
        }
        // why: a pinned line is hidden at the viewport edge, and a clamped one waits there, not on a boundary.
        if (!divider || divider.hasAttribute('data-pinned')) continue;
        const at = divider.getBoundingClientRect().top;
        const header = element.querySelector('[role="row"][aria-rowindex="1"]')?.getBoundingClientRect().bottom ?? 0;
        if (at <= header + 2 || at >= element.getBoundingClientRect().bottom - 2) continue;
        lines.push(at - origin());
      }
      const stray = [];
      for (const y of lines) {
        if (![...edgesEver].some((edge) => Math.abs(edge - y) <= 1.5)) stray.push(y);
      }
      return { worst: stray.length, seen: lines.length };
    });
    // why: on a phone the line is mostly pinned or held at an edge, so only the wide layout must show it between rows.
    if (size.width > 1000) expect(worst.seen).toBeGreaterThan(10);
    // why: a glide between two boundaries would put the line at a height that was never a row edge, through the text between.
    expect(worst.worst).toBe(0);
  }
});

test('split Network keeps both now lines a third down after seeking and two seconds of playback', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const base = server().origin;
  const ids = [uniqueId('dense'), uniqueId('sparse')];
  for (const [index, id] of ids.entries()) {
    const bundle = await cloneBundle(page.request, base, 'demo-shop', id);
    const start = (bundle.events[0] as { timestamp: number }).timestamp;
    bundle.events.push({ type: 5, timestamp: start + 40_000, data: { tag: 'end', payload: {} } });
    bundle.meta.duration = 40_000;
    bundle.steps = [];
    const interval = index === 0 ? 250 : 700;
    bundle.network = Array.from({ length: Math.floor(39_000 / interval) }, (_, i) => ({
      id: `request-${i}`,
      at: i * interval,
      method: 'GET',
      url: `https://shop.test/${i}`,
      duration: 10,
      status: 200,
      statusText: 'OK',
      requestHeaders: [],
      responseHeaders: [],
    }));
    await postBundle(page.request, base, bundle);
  }
  await openReplay(page, `${base}/r/${ids[0]}?with=${ids[1]}&layout=grid`);
  await page.getByRole('tab', { name: /^Network/ }).click();
  const lists = page.getByTestId('split-network').getByTestId('network-list');
  await expect(lists).toHaveCount(2);
  const aligned = () =>
    lists.evaluateAll((panes) => {
      const offsets = panes.map((pane) => {
        const line = pane.querySelector('.now-divider:not([data-pinned])');
        const header = pane.querySelector('[aria-rowindex="1"]');
        if (!line || !header) return NaN;
        const top = header.getBoundingClientRect().bottom;
        return line.getBoundingClientRect().top - top - (pane.getBoundingClientRect().bottom - top) / 3;
      });
      return offsets.length === 2 && offsets.every((offset) => Math.abs(offset) <= 16);
    });
  await page.getByRole('slider', { name: 'Seek', exact: true }).fill('20900');
  await expect(page.getByTestId('playhead')).toHaveText('0:20.9');
  await expect.poll(aligned).toBe(true);
  await page.getByRole('button', { name: 'Play', exact: true }).first().click();
  await expect(page.getByTestId('playhead')).toHaveText(/0:(22\.9|2[3-4]\.)/);
  await page.getByRole('button', { name: 'Pause', exact: true }).first().click();
  await expect.poll(aligned).toBe(true);
});
