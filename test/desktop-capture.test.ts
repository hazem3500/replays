import { createServer } from 'node:http';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';

import { afterEach, describe, expect, it } from 'vitest';

import { upload } from '../src/capture/bundle-io.ts';
import { parseArgs } from '../src/capture/capture.ts';
import { desktopTrack, firstFrameAt, tiledViewport } from '../src/capture/desktop.ts';
import { createTerminal } from '../src/capture/terminal.ts';
import { uploadSummary } from '../src/capture/upload-report.ts';
import { createApp } from '../src/server/app.ts';
import { ReplayStore } from '../src/server/store.ts';
import type { ReplayBundle } from '../src/shared/replay.ts';
import { appDefaults, replay } from './fixtures.ts';

const argv = ['--url', 'https://example.com', '--output', join(tmpdir(), 'replays-unused')];
const servers: Array<ReturnType<typeof createServer>> = [];

const closeServer = (server: ReturnType<typeof createServer>) => new Promise<void>((resolve) => server.close(() => resolve()));

async function start() {
  const root = await mkdtemp(join(tmpdir(), 'replays-desktop-'));
  const store = new ReplayStore(join(root, 'data'), join(root, 'sample'));
  const handle = createApp({ ...appDefaults(), store, clientDir: join(root, 'client') });
  const server = createServer((request, response) => void handle(request, response));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('test server has no port');
  return { origin: `http://127.0.0.1:${address.port}`, root };
}

const withDesktop = (): ReplayBundle => ({
  ...replay(),
  meta: { ...replay().meta, videos: [desktopTrack({ startedAt: 1_000, duration: 5_000 }, 1_250, { width: 1600, height: 900 })] },
});

describe('--desktop flags', () => {
  it('records headed with each window in its own column when no viewport is given', async () => {
    const args = await parseArgs([...argv, '--desktop', '--window', 'https://example.org']);

    expect(args.headed).toBe(true);
    expect(args.viewport).toEqual({ width: 800, height: 813 });
    expect(args.desktop).toEqual({ size: { width: 1600, height: 900 }, windows: ['https://example.org'] });
  });

  it('keeps an explicit viewport', async () => {
    const args = await parseArgs([...argv, '--desktop', '--desktop-size', '1280x720', '--viewport', '1000x600']);

    expect(args.viewport).toEqual({ width: 1000, height: 600 });
    expect(args.desktop?.size).toEqual({ width: 1280, height: 720 });
  });

  it('refuses --window without --desktop', async () => {
    await expect(parseArgs([...argv, '--window', 'https://example.org'])).rejects.toThrow(/require --desktop/);
  });

  it('refuses a desktop size that is odd or too small', async () => {
    await expect(parseArgs([...argv, '--desktop', '--desktop-size', '1601x900'])).rejects.toThrow(/even numbers/);
    await expect(parseArgs([...argv, '--desktop', '--desktop-size', '320x240'])).rejects.toThrow(/at least 640x480/);
  });

  it('refuses more than three extra windows', async () => {
    const windows = ['a', 'b', 'c', 'd'].flatMap((name) => ['--window', `https://${name}.example.com`]);
    await expect(parseArgs([...argv, '--desktop', ...windows])).rejects.toThrow(/at most 4 windows/);
  });

  it('refuses compressed waits, which would put the video out of step', async () => {
    await expect(parseArgs([...argv, '--desktop', '--compress-waits'])).rejects.toThrow(/--compress-waits cannot be combined/);
  });

  it('refuses a window url that is not https', async () => {
    await expect(parseArgs([...argv, '--desktop', '--window', 'ftp://example.org'])).rejects.toThrow(/--window/);
  });
});

describe('desktop track', () => {
  it('places the video on the replay clock by when its first frame was grabbed', () => {
    expect(desktopTrack({ startedAt: 1_000.4, duration: 5_000.2 }, 1_250, { width: 1600, height: 900 })).toEqual({
      id: 'desktop',
      label: 'Desktop',
      kind: 'desktop',
      offset: -250,
      duration: 5_000,
      width: 1600,
      height: 900,
    });
  });

  it("reads the first frame's wall clock from ffmpeg's log", () => {
    const log = "Input #0, x11grab, from ':90':\n  Duration: N/A, start: 1796722988.323368, bitrate: 147456 kb/s\n";

    expect(firstFrameAt(log)).toBe(1_796_722_988_323);
    expect(firstFrameAt("Input #0, x11grab, from ':90':\n")).toBeUndefined();
  });

  it('leaves room for the browser toolbar in a tiled column', () => {
    expect(tiledViewport({ width: 1600, height: 900 }, 3)).toEqual({ width: 533, height: 813 });
  });
});

describe('desktop track upload', () => {
  afterEach(() => Promise.all(servers.splice(0).map(closeServer)));

  it('sends each track after the bundle so the server serves it back', async () => {
    const { origin, root } = await start();
    const output = await mkdtemp(join(root, 'out-'));
    await writeFile(join(output, 'video-desktop.mp4'), 'mp4-bytes');

    const result = await upload(withDesktop(), output, `${origin}/api/replays`);

    expect(result.videos).toEqual([{ id: 'desktop', uploaded: true }]);
    await expect((await fetch(`${origin}/api/replays/test-replay/videos/desktop`)).text()).resolves.toBe('mp4-bytes');
  });

  it('reports a missing track file without failing the replay', async () => {
    const { origin, root } = await start();
    const output = await mkdtemp(join(root, 'out-'));

    const result = await upload(withDesktop(), output, `${origin}/api/replays`);

    expect(result.videos).toEqual([{ id: 'desktop', uploaded: false, error: 'the video file was not found next to replay.json' }]);
  });

  it('names a skipped track in the upload summary', () => {
    const out = createTerminal({ env: {}, stream: Object.assign(new PassThrough(), { isTTY: true }) });
    const text = uploadSummary(out, { id: 'a', url: 'https://r.example/r/a', videos: [{ id: 'desktop', uploaded: false, error: 'gone' }] });

    expect(text).toContain('desktop video skipped: gone');
  });
});
