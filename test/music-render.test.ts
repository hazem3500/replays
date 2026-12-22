import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/server/app.ts';
import type { MusicSettings } from '../src/server/music-config.ts';
import { RenderQueue, type RenderTask } from '../src/server/render-queue.ts';
import type { RenderService } from '../src/server/render-routes.ts';
import { ffmpegArgs } from '../src/server/renderer.ts';
import { ReplayStore } from '../src/server/store.ts';
import { editsVersion, type ReplayEdits } from '../src/shared/edits.ts';
import { appDefaults, replay } from './fixtures.ts';

const servers: Array<ReturnType<typeof createServer>> = [];
async function closeServers() {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
}

describe('ffmpeg arguments with music', () => {
  const plain = { fps: 30, crf: 23, output: '/work/out.mp4' };

  it('leave the encoder exactly as it was without music', () => {
    expect(ffmpegArgs(plain)).toEqual([
      '-hide_banner',
      '-nostats',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'image2pipe',
      '-c:v',
      'mjpeg',
      '-framerate',
      '30',
      '-i',
      '-',
      '-vf',
      'pad=ceil(iw/2)*2:ceil(ih/2)*2,scale=out_range=tv,format=yuv420p',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-f',
      'mp4',
      '/work/out.mp4',
    ]);
  });

  it('repeat the track as a second input, map only its audio, and cut it at the video length', () => {
    const args = ffmpegArgs({ ...plain, music: { file: '/music/calm.mp3', volume: 0.2, outputMs: 10_000 } });
    const text = args.join(' ');
    expect(text).toContain('-i - -stream_loop -1 -i /music/calm.mp3 -vf');
    expect(text).toContain('-map 0:v:0 -map 1:a:0');
    expect(text).toContain('-c:a aac -b:a 160k -ar 48000 -ac 2 -t 10 -movflags +faststart');
    expect(args.at(-1)).toBe('/work/out.mp4');
  });

  it('apply the gain and a two second fade that ends with the video', () => {
    const args = ffmpegArgs({ ...plain, music: { file: '/m.mp3', volume: 0.2, outputMs: 10_000 } });
    expect(args[args.indexOf('-af') + 1]).toBe('volume=0.2,afade=t=out:st=8:d=2');
  });

  it('fade a short video over its last third', () => {
    const args = ffmpegArgs({ ...plain, music: { file: '/m.mp3', volume: 0.4, outputMs: 3000 } });
    expect(args[args.indexOf('-af') + 1]).toBe('volume=0.4,afade=t=out:st=2:d=1');
    expect(args[args.indexOf('-t') + 1]).toBe('3');
  });

  it('keep millisecond precision for a video that is a whole number of frames long', () => {
    const args = ffmpegArgs({ ...plain, music: { file: '/m.mp3', volume: 1, outputMs: (100 / 30) * 1000 } });
    expect(args[args.indexOf('-t') + 1]).toBe('3.333');
    expect(args[args.indexOf('-af') + 1]).toBe('volume=1,afade=t=out:st=2.222:d=1.111');
  });

  it('leave out the fade for a video with no length', () => {
    const args = ffmpegArgs({ ...plain, music: { file: '/m.mp3', volume: 0.4, outputMs: 0 } });
    expect(args[args.indexOf('-af') + 1]).toBe('volume=0.4');
  });

  it('keep the track input before the output options', () => {
    const args = ffmpegArgs({ ...plain, music: { file: '/m.mp3', volume: 0.4, outputMs: 5000 } });
    expect(args.indexOf('-stream_loop')).toBeLessThan(args.indexOf('-vf'));
    expect(args.indexOf('-map')).toBeGreaterThan(args.indexOf('-i'));
  });
});

const library = (file: string): MusicSettings => ({
  tracks: [
    { id: 'calm', title: 'Calm', license: 'CC0 1.0', file, contentType: 'audio/mpeg' },
    { id: 'bright', title: 'Bright', license: 'CC0 1.0', file: `${file}.bright`, contentType: 'audio/mpeg' },
  ],
});

function statusOf(body: unknown): { jobId?: string; status?: string } {
  if (typeof body !== 'object' || body === null) return {};
  return {
    ...('jobId' in body && typeof body.jobId === 'string' ? { jobId: body.jobId } : {}),
    ...('status' in body && typeof body.status === 'string' ? { status: body.status } : {}),
  };
}

async function start(options: { music?: boolean } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'replays-music-render-'));
  const store = new ReplayStore(join(root, 'data'), join(root, 'sample'));
  await store.save(replay());
  const clientDir = join(root, 'client');
  await mkdir(clientDir);
  const tasks: RenderTask[] = [];
  const queue = new RenderQueue({
    dataDir: store.dataDir,
    runner: async (task) => {
      tasks.push(task);
      await writeFile(task.output, 'mp4');
    },
  });
  const render: RenderService = {
    tools: { available: true, chromiumPath: '/bin/chromium', ffmpegPath: 'ffmpeg' },
    queue,
    token: 'a'.repeat(43),
    clientDir,
    maxDurationMs: 60_000,
  };
  const handle = createApp({
    ...appDefaults(),
    beta: { editor: true, malleable: false },
    ...(options.music === false ? {} : { music: library('/music/calm.mp3') }),
    store,
    clientDir,
    render,
  });
  const server = createServer((request, response) => void handle(request, response));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  const origin = `http://127.0.0.1:${address.port}`;
  const save = async (music?: ReplayEdits['music']) => {
    const { version } = await store.readEdits('test-replay');
    const saved = await store.saveEdits(
      'test-replay',
      { version: 1, cuts: [], ...(music ? { music } : {}) },
      { by: 'ada@example.com', ifVersion: version ?? null },
    );
    return editsVersion(saved.edits);
  };
  const exportVideo = async (edits: string) => {
    const endpoint = `${origin}/api/replays/test-replay/render`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ edits }),
    });
    let job = statusOf(await response.json());
    for (let i = 0; i < 100 && job.status !== 'done' && response.status < 400; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      job = statusOf(await (await fetch(`${endpoint}?edits=${edits}`)).json());
    }
    return { response, job };
  };
  return { save, exportVideo, tasks };
}

describe('exporting a replay with music', () => {
  afterEach(closeServers);

  it('hands the renderer the library file at the entry volume', async () => {
    const { save, exportVideo, tasks } = await start();
    const edits = await save({ track: 'calm', volume: 0.2 });
    await exportVideo(edits);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ edits, music: { file: '/music/calm.mp3', volume: 0.2 } });
  });

  it('uses the default volume for an entry without one', async () => {
    const { save, exportVideo, tasks } = await start();
    await exportVideo(await save({ track: 'calm' }));
    expect(tasks[0]?.music).toEqual({ file: '/music/calm.mp3', volume: 0.4 });
  });

  it('exports without music, and still succeeds, for a track the library no longer has', async () => {
    const { save, exportVideo, tasks } = await start();
    const { job } = await exportVideo(await save({ track: 'gone' }));
    expect(job.status).toBe('done');
    expect(tasks[0]).toBeDefined();
    expect(tasks[0]).not.toHaveProperty('music');
  });

  it('exports without music when the host lists no tracks', async () => {
    const { save, exportVideo, tasks } = await start({ music: false });
    await exportVideo(await save({ track: 'calm' }));
    expect(tasks[0]).not.toHaveProperty('music');
  });

  it('gives no music to an edit list that has none', async () => {
    const { save, exportVideo, tasks } = await start();
    await exportVideo(await save());
    expect(tasks[0]).not.toHaveProperty('music');
  });

  it('renders a new video when the track or the volume changes, never reusing the old one', async () => {
    const { save, exportVideo, tasks } = await start();
    const ids = new Set<string | undefined>();
    for (const music of [{ track: 'calm' }, { track: 'bright' }, { track: 'calm', volume: 0.1 }]) {
      ids.add((await exportVideo(await save(music))).job.jobId);
    }
    expect(ids.size).toBe(3);
    expect(tasks.map((task) => task.music?.file)).toEqual(['/music/calm.mp3', '/music/calm.mp3.bright', '/music/calm.mp3']);
  });

  it('keeps refusing an export of an edit list that changed since the page loaded', async () => {
    const { save, exportVideo, tasks } = await start();
    const old = await save({ track: 'calm' });
    await save({ track: 'bright' });
    const { response } = await exportVideo(old);
    expect(response.status).toBe(409);
    expect(tasks).toHaveLength(0);
  });
});
