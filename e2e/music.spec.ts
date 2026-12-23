import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, type Page, test } from '@playwright/test';

import { cloneBundle, postBundle, serveApp } from './support.ts';

/** A quiet two second tone as a WAV file: the host's recording in these tests. */
function tone() {
  const rate = 8000;
  const samples = rate * 2;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index++)
    wav.writeInt16LE(Math.round(Math.sin((index / rate) * 2 * Math.PI * 220) * 3000), 44 + index * 2);
  return wav;
}

function musicEnv(): Record<string, string> {
  const dir = mkdtempSync(join(tmpdir(), 'replays-e2e-music-'));
  writeFileSync(join(dir, 'calm.wav'), tone());
  writeFileSync(join(dir, 'bright.wav'), tone());
  const tracks = [
    { id: 'calm', title: 'Calm morning', artist: 'Ada Example', file: './calm.wav', license: 'CC0 1.0', durationMs: 2000 },
    { id: 'bright', title: 'Bright start', file: './bright.wav', license: 'CC0 1.0', durationMs: 2000 },
  ];
  const config = join(dir, 'config.json');
  writeFileSync(config, JSON.stringify({ music: { tracks } }));
  return { REPLAYS_BETA_EDITOR: 'true', REPLAYS_CONFIG: config };
}

const server = serveApp(musicEnv);
const plain = serveApp({ REPLAYS_BETA_EDITOR: 'true' });
const base = () => server().origin;
test.use({ reducedMotion: 'reduce' });

async function upload(page: Page, origin: string, name: string, edits?: Record<string, unknown>) {
  const id = `${name}-${Date.now().toString(36)}`;
  await postBundle(page.request, origin, await cloneBundle(page.request, origin, 'demo-shop', id, 'Music check'));
  if (edits) {
    const saved = await page.request.put(`${origin}/api/replays/${id}/edits`, {
      headers: { origin, 'if-match': '"e.none"' },
      data: { version: 1, cuts: [], ...edits },
    });
    expect(saved.ok()).toBe(true);
  }
  return id;
}

async function openEditor(page: Page, origin: string, id: string) {
  await page.goto(`${origin}/r/${id}/edit`);
  await expect(page.getByTestId('timeline')).toHaveAttribute('data-ready', 'true');
}

async function savedMusic(page: Page, id: string): Promise<unknown> {
  const body: unknown = await (await page.request.get(`${base()}/api/replays/${id}/edits`)).json();
  if (typeof body === 'object' && body !== null && 'music' in body) return body.music;
}
const audio = (page: Page) => page.getByTestId('replay-music');
const paused = (page: Page) => audio(page).evaluate((element: HTMLAudioElement) => element.paused);

test('Add offers Music; choosing a track puts one strip on the timeline and saves it at the default volume', async ({ page }) => {
  const id = await upload(page, base(), 'music-add');
  await openEditor(page, base(), id);
  await expect(page.getByTestId('lane-music')).toHaveCount(0);
  await page.getByTestId('add-effect').click();
  await page.getByTestId('add-music').click();
  await expect(page.getByTestId('music-picker')).toBeVisible();
  await page.getByTestId('music-track-calm').click();
  await expect(page.getByTestId('music-track-calm')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('music-strip')).toHaveText('Calm morning · 40%');
  await expect.poll(() => savedMusic(page, id)).toEqual({ track: 'calm' });
});

test('the volume slider changes the saved volume, and Remove takes the music and its strip away', async ({ page }) => {
  const id = await upload(page, base(), 'music-volume', { music: { track: 'calm' } });
  await openEditor(page, base(), id);
  await page.getByTestId('music-strip').click();
  // invariant: opening the picker never puts the keyboard on Remove, where Space would delete the music.
  await expect(page.getByTestId('music-track-calm')).toBeFocused();
  await page.getByRole('slider', { name: 'Volume' }).press('ArrowRight');
  await expect(page.getByTestId('music-strip')).toHaveText('Calm morning · 45%');
  await expect.poll(() => savedMusic(page, id)).toEqual({ track: 'calm', volume: 0.45 });
  await page.getByTestId('music-remove').click();
  await expect(page.getByTestId('music-strip')).toHaveCount(0);
  await expect.poll(() => savedMusic(page, id)).toBeUndefined();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('music-strip')).toHaveText('Calm morning · 45%');
});

test('the preview plays the track with the video and stops with it', async ({ page }) => {
  const id = await upload(page, base(), 'music-preview', { music: { track: 'calm', volume: 0.5 } });
  await openEditor(page, base(), id);
  expect(await paused(page)).toBe(true);
  await page.getByTestId('editor-play').click();
  await expect.poll(() => paused(page)).toBe(false);
  expect(await audio(page).evaluate((element: HTMLAudioElement) => element.volume)).toBeCloseTo(0.5);
  await page.getByTestId('editor-play').click();
  await expect.poll(() => paused(page)).toBe(true);
});

/** Where the two second track sits against the wall clock, in seconds: steady while it plays on, shifted when it is moved. */
const phase = (page: Page) =>
  audio(page).evaluate((element: HTMLAudioElement) => (((element.currentTime - performance.now() / 1000) % 2) + 2) % 2);
const apart = (a: number, b: number) => Math.min(Math.abs(a - b), 2 - Math.abs(a - b));
/** The playhead in seconds, from its clock text such as 0:01.5. */
const playheadSeconds = async (page: Page) => {
  const [minutes = '0', seconds = '0'] = ((await page.getByTestId('editor-clock').textContent()) ?? '').split(':');
  return Number(minutes) * 60 + Number(seconds);
};

test('removing a cut the playhead has already passed moves the music, so the preview matches the export', async ({ page }) => {
  const id = await upload(page, base(), 'music-live-edit', {
    music: { track: 'calm' },
    cuts: [{ id: 'cut-1', from: 500, to: 1500 }],
  });
  await openEditor(page, base(), id);
  await page.getByTestId('editor-play').click();
  // invariant: the preview skips the cut, so it lies behind the playhead from here on.
  await expect.poll(() => playheadSeconds(page), { timeout: 10_000 }).toBeGreaterThan(2);
  expect(await paused(page)).toBe(false);
  const before = await phase(page);
  await page.getByTestId('region-cut').locator('.tl-region-body').click();
  await page.keyboard.press('Backspace');
  await expect(page.getByTestId('region-cut')).toHaveCount(0);
  // invariant: the second the cut hid is back before the playhead, so the track moves by it: half a turn of the two second track.
  await expect.poll(async () => apart(await phase(page), before)).toBeGreaterThan(0.7);
});

test('listening to a track in the picker does not choose it', async ({ page }) => {
  const id = await upload(page, base(), 'music-listen', { music: { track: 'calm' } });
  await openEditor(page, base(), id);
  await page.getByTestId('music-strip').click();
  await page.getByTestId('music-sample-bright').click();
  await expect(page.getByTestId('music-sample-bright')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('music-sample-bright').click();
  await expect(page.getByTestId('music-sample-bright')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('music-strip')).toHaveText('Calm morning · 40%');
});

test('a track the host no longer lists says so and can be replaced', async ({ page }) => {
  const id = await upload(page, base(), 'music-missing', { music: { track: 'retired' } });
  await openEditor(page, base(), id);
  await expect(page.getByTestId('music-strip')).toHaveText('Track unavailable · 40%');
  await page.getByTestId('music-strip').click();
  await expect(page.getByTestId('music-missing')).toBeVisible();
  await page.getByTestId('music-track-bright').click();
  await expect(page.getByTestId('music-strip')).toHaveText('Bright start · 40%');
});

test('in the viewer the music waits for the person’s own play click, and the mute button silences it', async ({ page }) => {
  const id = await upload(page, base(), 'music-viewer', { music: { track: 'calm' } });
  await page.goto(`${base()}/r/${id}`);
  await expect(audio(page)).toBeAttached();
  expect(await paused(page)).toBe(true);
  await page.getByRole('group', { name: 'Playback controls' }).getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => paused(page)).toBe(false);
  await page.getByRole('button', { name: 'Mute music' }).click();
  await expect(page.getByRole('button', { name: 'Turn music on' })).toBeVisible();
  await expect.poll(() => audio(page).evaluate((element: HTMLAudioElement) => element.muted || element.volume === 0)).toBe(true);
});

test('a replay without music has no music control in the viewer', async ({ page }) => {
  const id = await upload(page, base(), 'music-none', { zooms: [{ id: 'zoom-1', from: 1000, to: 3000, scale: 1.8 }] });
  await page.goto(`${base()}/r/${id}`);
  await expect(page.getByRole('group', { name: 'Playback controls' })).toBeVisible();
  await expect(page.getByTestId('music-switch')).toHaveCount(0);
  await expect(audio(page)).toHaveCount(0);
});

test('a host without a music library does not offer Music', async ({ page }) => {
  const origin = plain().origin;
  const id = await upload(page, origin, 'music-off');
  await openEditor(page, origin, id);
  await page.getByTestId('add-effect').click();
  await expect(page.getByRole('menuitem', { name: /Zoom/ })).toBeVisible();
  await expect(page.getByTestId('add-music')).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });

  test('More opens the music sheet; a chosen track shows as one strip under the timeline', async ({ page }) => {
    const id = await upload(page, base(), 'music-phone');
    await openEditor(page, base(), id);
    await page.locator('.editor-add-more').tap();
    await page.getByTestId('add-music').tap();
    await page.getByTestId('music-track-bright').tap();
    await page.getByTestId('mobile-object-done').tap();
    const strip = page.getByTestId('music-strip');
    await expect(strip).toHaveText('Bright start · 40%');
    expect((await strip.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await expect.poll(() => savedMusic(page, id)).toEqual({ track: 'bright' });
  });
});
