/* why: only a real MP4 proves the music contract, so this renders the committed sample replay with headless Chromium +
 * ffmpeg (skipped without them, like render.integration.test.ts): with music the file has one AAC stream that
 * runs as long as the video (the 2 s tone loops), without it there is no audio stream at all, and a track ffmpeg
 * cannot decode fails the export instead of hanging it. The tone is generated here with ffmpeg; no audio is committed.
 * Needs `pnpm build` (dist/client/render.html).
 */
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/server/app.ts';
import type { MusicSettings } from '../src/server/music-config.ts';
import { RenderQueue } from '../src/server/render-queue.ts';
import { createRenderer, detectRenderTools, renderToken } from '../src/server/renderer.ts';
import { ReplayStore } from '../src/server/store.ts';
import { editsVersion, type ReplayEdits } from '../src/shared/edits.ts';
import { appDefaults } from './fixtures.ts';

const root = resolve(import.meta.dirname, '..');
const id = 'demo-shop';
const sample = join(root, 'sample', `${id}.json`);
const tools = await detectRenderTools();
const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );
const ready = tools.available && (await exists(join(root, 'dist/client/render.html'))) && (await exists(sample));

const TONE_SECONDS = 2;

interface Probed {
  streams: Array<{ codec_type: string; codec_name: string; duration?: string }>;
  format: { duration: string };
}

const isProbed = (value: unknown): value is Probed =>
  typeof value === 'object' && value !== null && 'streams' in value && Array.isArray(value.streams) && 'format' in value;

function jobOf(body: unknown): { status?: string; error?: string } {
  if (typeof body !== 'object' || body === null) return {};
  return {
    ...('status' in body && typeof body.status === 'string' ? { status: body.status } : {}),
    ...('error' in body && typeof body.error === 'string' ? { error: body.error } : {}),
  };
}

function probe(file: string): Probed {
  const result = spawnSync(
    tools.ffmpegPath.replace(/ffmpeg$/, 'ffprobe'),
    ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,duration:format=duration', '-of', 'json', file],
    { encoding: 'utf8' },
  );
  const parsed: unknown = JSON.parse(result.stdout);
  if (!isProbed(parsed)) throw new Error(`ffprobe read no streams from ${file}`);
  return parsed;
}

/** Mean volume in dB of `seconds` of the file's audio from `start`, optionally through an audio `filter` first. */
function loudness(file: string, start: number, seconds: number, filter?: string) {
  const result = spawnSync(
    tools.ffmpegPath,
    [
      '-v',
      'info',
      '-ss',
      String(start),
      '-t',
      String(seconds),
      '-i',
      file,
      '-vn',
      '-af',
      [filter, 'volumedetect'].filter(Boolean).join(','),
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf8' },
  );
  const match = /mean_volume: (-?[\d.]+) dB/.exec(result.stderr);
  if (!match) throw new Error(`no volume measured: ${result.stderr.slice(-400)}`);
  return Number(match[1]);
}

const servers: Array<ReturnType<typeof createServer>> = [];

async function boot() {
  const work = await mkdtemp(join(tmpdir(), 'replays-render-music-'));
  const dataDir = join(work, 'data');
  await mkdir(join(dataDir, id), { recursive: true });
  await copyFile(sample, join(dataDir, id, 'replay.json'));
  const tone = join(work, 'tone.wav');
  const made = spawnSync(
    tools.ffmpegPath,
    ['-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${TONE_SECONDS}`, '-c:a', 'pcm_s16le', tone],
    { encoding: 'utf8' },
  );
  if (made.status !== 0) throw new Error(`could not make the tone: ${made.stderr}`);
  const broken = join(work, 'broken.wav');
  await writeFile(broken, 'this is not audio at all');
  const music: MusicSettings = {
    tracks: [
      { id: 'tone', title: 'Tone', license: 'CC0 1.0', file: tone, contentType: 'audio/wav' },
      { id: 'broken', title: 'Broken', license: 'CC0 1.0', file: broken, contentType: 'audio/wav' },
    ],
  };
  const store = new ReplayStore(dataDir, join(work, 'sample'));
  const token = renderToken();
  let origin = '';
  const clientDir = join(root, 'dist/client');
  const queue = new RenderQueue({
    dataDir,
    runner: createRenderer({ origin: () => origin, token, tools, fps: 15, pageUrl: (replay) => `${origin}/internal/render/${replay}` }),
  });
  const handle = createApp({
    ...appDefaults(),
    beta: { editor: true, malleable: false },
    music,
    store,
    clientDir,
    render: { tools, queue, token, clientDir, maxDurationMs: 60 * 60_000 },
  });
  const server = createServer((request, response) => void handle(request, response));
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  origin = `http://127.0.0.1:${address.port}`;

  async function exportWith(edits: ReplayEdits) {
    const { version } = await store.readEdits(id);
    const saved = await store.saveEdits(id, edits, { by: 'test', ifVersion: version ?? null });
    const variant = editsVersion(saved.edits);
    const endpoint = `${origin}/api/replays/${id}/render`;
    await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ edits: variant }),
    });
    let job: { status?: string; error?: string } = {};
    for (let i = 0; i < 1200 && job.status !== 'done' && job.status !== 'failed'; i++) {
      await new Promise((r) => setTimeout(r, 250));
      job = jobOf(await (await fetch(`${endpoint}?edits=${variant}`)).json());
    }
    if (job.status !== 'done') return { job };
    const file = join(work, `out-${variant || 'plain'}.mp4`);
    const video = await fetch(`${endpoint}/file?edits=${variant}`);
    await writeFile(file, Buffer.from(await video.arrayBuffer()));
    return { job, file };
  }
  async function exportFile(edits: ReplayEdits) {
    const { job, file } = await exportWith(edits);
    if (!file) throw new Error(`export ${job.status ?? 'never finished'}: ${job.error ?? 'no error given'}`);
    return file;
  }
  return { exportWith, exportFile };
}

describe.skipIf(!ready)('server-side render with background music (Chromium + ffmpeg)', () => {
  afterAll(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

  it('lays a looping, fading AAC track under the video for exactly its length', { timeout: 300_000 }, async () => {
    const { exportFile } = await boot();
    const info = probe(await exportFile({ version: 1, cuts: [], music: { track: 'tone', volume: 0.5 } }));
    const audio = info.streams.filter((stream) => stream.codec_type === 'audio');
    const video = info.streams.find((stream) => stream.codec_type === 'video');
    const videoSeconds = Number(video?.duration ?? info.format.duration);
    expect(audio).toHaveLength(1);
    expect(audio[0]?.codec_name).toBe('aac');
    expect(videoSeconds).toBeGreaterThan(TONE_SECONDS + 0.5);
    expect(Math.abs(Number(audio[0]?.duration) - videoSeconds)).toBeLessThanOrEqual(0.15);
  });

  it(
    'keeps the track at its own pace through a cut and a speed-up, ending with the shorter video in a fade',
    { timeout: 300_000 },
    async () => {
      const { exportFile } = await boot();
      const file = await exportFile({
        version: 1,
        cuts: [{ id: 'cut-1', from: 1000, to: 2500 }],
        speeds: [{ id: 'speed-1', from: 4000, to: 7000, rate: 3 }],
        music: { track: 'tone', volume: 1 },
      });
      const info = probe(file);
      const audio = info.streams.filter((stream) => stream.codec_type === 'audio');
      const video = info.streams.find((stream) => stream.codec_type === 'video');
      const videoSeconds = Number(video?.duration ?? info.format.duration);
      // why: 8.8 s recorded, less the 1.5 s cut and the 2 s the 3x stretch saves.
      expect(videoSeconds).toBeGreaterThan(4.5);
      expect(videoSeconds).toBeLessThan(6);
      expect(Math.abs(Number(audio[0]?.duration) - videoSeconds)).toBeLessThanOrEqual(0.15);
      // why: a sped-up track would be a higher tone; the 440 Hz tone must still be 440 Hz inside the sped-up stretch.
      expect(loudness(file, 3, 0.5, 'bandpass=f=440:width_type=h:w=40')).toBeGreaterThan(
        loudness(file, 3, 0.5, 'bandpass=f=1320:width_type=h:w=40') + 20,
      );
      expect(loudness(file, videoSeconds - 0.3, 0.25)).toBeLessThan(loudness(file, 1, 0.5) - 12);
    },
  );

  it('has no audio stream at all without music', { timeout: 300_000 }, async () => {
    const { exportFile } = await boot();
    const info = probe(await exportFile({ version: 1, cuts: [] }));
    expect(info.streams.map((stream) => stream.codec_type)).toEqual(['video']);
  });

  it('fails the export with the decoder message for a track ffmpeg cannot read', { timeout: 300_000 }, async () => {
    const { exportWith } = await boot();
    const { job } = await exportWith({ version: 1, cuts: [], music: { track: 'broken' } });
    expect(job.status).toBe('failed');
    expect(job.error).toMatch(/ffmpeg/i);
  });
});
