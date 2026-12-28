import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { capture, parseArgs } from '../src/capture/capture.ts';
import { startDemoServer } from '../scripts/demo-server.mjs';
import { boxOf, openReplay, origin } from './support.ts';

test.use({ hasTouch: true, isMobile: true });
let recording: string;

test.beforeAll(async () => {
  const demo = await startDemoServer();
  const output = await mkdtemp(join(tmpdir(), 'replays-phone-fullscreen-'));
  try {
    const args = await parseArgs([
      '--url',
      demo.origin,
      '--viewport',
      '390x844',
      '--output',
      output,
      '--id',
      'demo-shop',
      '--steps',
      JSON.stringify([{ kind: 'wait', ms: 500, label: 'Read the shop' }]),
    ]);
    const result = await capture(args);
    recording = await readFile(result.replayPath, 'utf8');
  } finally {
    demo.server.close();
    await rm(output, { recursive: true, force: true });
  }
});

for (const compare of [false, true]) {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ]) {
    test(`a tall recording fits ${compare ? 'compare' : 'single'} fullscreen at ${viewport.width} pixels wide`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.route('**/api/replays/demo-shop', (route) => route.fulfill({ contentType: 'application/json', body: recording }));
      await openReplay(page, `${origin()}/r/demo-shop${compare ? '?with=human-demo&layout=grid' : ''}`);
      await page.getByRole('button', { name: 'Fullscreen', exact: true }).filter({ visible: true }).first().tap();
      await expect.poll(() => page.evaluate(() => document.fullscreenElement?.className)).toBe('player-region');
      const stage = await boxOf(page.locator('.player-stage, .ct-area'));
      expect(stage.height).toBeGreaterThanOrEqual(viewport.height - 1);
      const controls = await boxOf(page.getByRole('group', { name: 'Playback controls' }));
      expect(controls.y).toBeLessThan(stage.y + stage.height);
      const frame = await boxOf(page.locator(compare ? '.ct-tile[data-current] .ct-host' : '.player-frame'));
      expect(frame.height).toBeGreaterThan(frame.width);
      expect(frame.x).toBeGreaterThanOrEqual(0);
      expect(frame.y).toBeGreaterThanOrEqual(stage.y);
      expect(frame.x + frame.width).toBeLessThanOrEqual(viewport.width);
      expect(frame.y + frame.height).toBeLessThanOrEqual(stage.y + stage.height + 1);
      await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).filter({ visible: true }).tap();
      await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
    });
  }
}
