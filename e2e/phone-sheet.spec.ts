import { type APIRequestContext, type CDPSession, expect, type Page, test } from '@playwright/test';

import { cloneBundle, openReplay, postBundle, serveApp, uniqueId } from './support.ts';

// why: the portrait tests upload recordings; on the shared server they changed the sample counts other specs assert.
const server = serveApp();

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

const viewer = (id = 'demo-shop') => `${server().origin}/r/${id}`;

const heights = (page: Page) =>
  page.evaluate(() => {
    const rects = Object.fromEntries(
      ['inspector', 'player-stage', 'transport'].map((name) => [
        name,
        document.querySelector(`.${name}`)?.getBoundingClientRect() ?? new DOMRect(),
      ]),
    );
    return {
      panel: rects.inspector?.height ?? 0,
      stage: rects['player-stage'] ?? new DOMRect(),
      transport: rects.transport ?? new DOMRect(),
      screen: innerHeight,
    };
  });

async function gripBox(page: Page) {
  const box = await page.getByRole('separator', { name: 'Panel size' }).boundingBox();
  if (!box) throw new Error('the sheet handle is not on screen');
  return box;
}

async function drag(cdp: CDPSession, x: number, from: number, to: number) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from }] });
  for (let step = 1; step <= 10; step++)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: from + ((to - from) * step) / 10 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const handle = (page: Page) => page.getByRole('separator', { name: 'Panel size' });

test('the handle steps the panel through its sizes from the keyboard and names each one', async ({ page }) => {
  await openReplay(page, viewer());
  await expect(handle(page)).toHaveAttribute('aria-valuetext', 'Panel open');
  const rest = (await heights(page)).panel;
  await handle(page).focus();
  await page.keyboard.press('ArrowUp');
  await expect(handle(page)).toHaveAttribute('aria-valuetext', 'Panel raised');
  await expect.poll(async () => (await heights(page)).panel).toBeGreaterThan(rest + 40);
  await page.keyboard.press('ArrowDown');
  await expect(handle(page)).toHaveAttribute('aria-valuetext', 'Panel open');
  await page.keyboard.press('ArrowDown');
  await expect(handle(page)).toHaveAttribute('aria-valuemin', '1');
  await expect(page.getByTestId('inspector-collapse')).toHaveCount(0);
  expect((await gripBox(page)).height).toBeGreaterThanOrEqual(44);
});

test('a raised panel leaves the transport in view and the page still', async ({ page }) => {
  await openReplay(page, viewer());
  await handle(page).focus();
  await page.keyboard.press('End');
  await expect(handle(page)).toHaveAttribute('aria-valuetext', 'Panel raised');
  await expect.poll(async () => (await heights(page)).stage.height).toBeLessThan(160);
  const { transport, screen } = await heights(page);
  expect(transport.top).toBeGreaterThan(0);
  expect(transport.bottom).toBeLessThan(screen);
  expect(await page.evaluate(() => (document.scrollingElement?.scrollHeight ?? 0) - innerHeight)).toBe(0);
});

test('dragging the handle up raises the panel and dragging down stops at the recording height', async ({ page }) => {
  await openReplay(page, viewer());
  const cdp = await page.context().newCDPSession(page);
  const grip = await gripBox(page);
  const rest = (await heights(page)).panel;
  await drag(cdp, grip.x + 120, grip.y + 10, grip.y - 260);
  await expect(handle(page)).toHaveAttribute('aria-valuetext', 'Panel raised');
  expect((await heights(page)).panel).toBeGreaterThan(rest);
  const raised = await gripBox(page);
  await drag(cdp, raised.x + 120, raised.y + 10, raised.y + 600);
  await expect(handle(page)).toHaveAttribute('aria-valuetext', 'Panel open');
  await expect.poll(async () => (await heights(page)).stage.height).toBeCloseTo(390 / 1.6, 0);
});

async function openPortrait(page: Page, request: APIRequestContext) {
  const id = uniqueId('tall');
  const bundle = await cloneBundle(request, server().origin, 'demo-shop', id);
  bundle.meta.viewport = { width: 390, height: 1400 };
  bundle.events = bundle.events.map((event) => {
    if (!isRecord(event) || event.type !== 4) return event;
    return { ...event, data: { ...(isRecord(event.data) ? event.data : {}), width: 390, height: 1400 } };
  });
  await postBundle(request, server().origin, bundle);
  await openReplay(page, viewer(id));
}

test('a portrait recording grows when folded and remembers its size', async ({ page, request }) => {
  await openPortrait(page, request);
  const stageOpen = (await heights(page)).stage.height;
  const fold = page.getByTestId('inspector-collapse');
  await expect(fold).toHaveAccessibleName('Collapse panel');
  await fold.tap();
  await expect(fold).toHaveAccessibleName('Expand panel');
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(async () => (await heights(page)).stage.height).toBeGreaterThan(stageOpen + 100);
  await expect(page.getByRole('tablist', { name: 'Replay diagnostics' })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => (document.scrollingElement?.scrollHeight ?? 0) - innerHeight)).toBe(0);
  await page.reload();
  await expect(page.getByTestId('inspector-collapse')).toHaveAccessibleName('Expand panel');
  await page.getByTestId('console-tab').tap();
  await expect(page.getByTestId('inspector-collapse')).toHaveAccessibleName('Collapse panel');
  await expect(page.getByTestId('console-tab')).toHaveAttribute('aria-selected', 'true');
});

test('a tall recording stays within its cap and leaves the panel and transport on screen', async ({ page, request }) => {
  await openPortrait(page, request);
  const { stage, transport, panel, screen } = await heights(page);
  expect(stage.height).toBeLessThanOrEqual(screen * 0.45 + 1);
  expect(stage.width).toBeLessThan(390);
  expect(transport.bottom).toBeLessThan(screen);
  expect(panel).toBeGreaterThan(250);
  await handle(page).press('Home');
  await expect(handle(page)).toHaveAttribute('aria-valuetext', 'Panel folded');
  await expect(page.getByTestId('inspector-collapse')).toHaveAttribute('aria-expanded', 'false');
});
