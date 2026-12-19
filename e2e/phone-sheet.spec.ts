import { type CDPSession, expect, type Page, test } from '@playwright/test';

import { cloneBundle, openReplay, origin, postBundle, uniqueId } from './support.ts';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

const viewer = (id = 'demo-shop') => `${origin()}/r/${id}`;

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
  await expect(handle(page)).toHaveAttribute('aria-valuetext', 'Panel folded');
  await expect(page.getByTestId('inspector-collapse')).toHaveAttribute('aria-expanded', 'false');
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

test('dragging the handle up raises the panel and a drag down folds it', async ({ page }) => {
  await openReplay(page, viewer());
  const cdp = await page.context().newCDPSession(page);
  const grip = await gripBox(page);
  const rest = (await heights(page)).panel;
  await drag(cdp, grip.x + 120, grip.y + 10, grip.y - 260);
  await expect(handle(page)).toHaveAttribute('aria-valuetext', 'Panel raised');
  expect((await heights(page)).panel).toBeGreaterThan(rest);
  const raised = await gripBox(page);
  await drag(cdp, raised.x + 120, raised.y + 10, raised.y + 600);
  await expect(handle(page)).toHaveAttribute('aria-valuetext', 'Panel folded');
});

test('a tall recording stays within its cap and leaves the panel and transport on screen', async ({ page, request }) => {
  const id = uniqueId('tall');
  const bundle = await cloneBundle(request, origin(), 'demo-shop', id);
  bundle.events = bundle.events.map((event) => {
    if (!isRecord(event) || event.type !== 4) return event;
    return { ...event, data: { ...(isRecord(event.data) ? event.data : {}), width: 390, height: 1400 } };
  });
  await postBundle(request, origin(), bundle);
  await openReplay(page, viewer(id));
  const { stage, transport, panel, screen } = await heights(page);
  expect(stage.height).toBeLessThanOrEqual(screen * 0.45 + 1);
  expect(stage.width).toBeLessThan(390);
  expect(transport.bottom).toBeLessThan(screen);
  expect(panel).toBeGreaterThan(250);
});
