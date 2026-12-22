import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/server/app.ts';
import type { MusicSettings } from '../src/server/music-config.ts';
import { ReplayStore } from '../src/server/store.ts';
import { appDefaults, replay } from './fixtures.ts';

const servers: Array<ReturnType<typeof createServer>> = [];
/** An auth adapter's answer for a visitor it does not know. */
const nobody = (): undefined => {};

async function closeServers() {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        }),
    ),
  );
}

const BYTES = Buffer.from('0123456789abcdefghij');

async function start(options: { closed?: boolean; editor?: boolean; empty?: boolean } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'replays-music-routes-'));
  const file = join(root, 'secret-folder-calm.mp3');
  await writeFile(file, BYTES);
  const store = new ReplayStore(join(root, 'data'), join(root, 'sample'));
  await store.save(replay());
  const clientDir = join(root, 'client');
  await mkdir(clientDir);
  const music: MusicSettings = options.empty
    ? { tracks: [] }
    : {
        tracks: [
          {
            id: 'calm',
            title: 'Calm morning',
            artist: 'Ada',
            durationMs: 90_000,
            license: 'CC0 1.0',
            licenseUrl: 'https://example.com/cc0',
            file,
            contentType: 'audio/mpeg',
          },
        ],
      };
  const handle = createApp({
    ...appDefaults(),
    ...(options.closed ? { auth: { name: 'closed', authenticate: nobody } } : {}),
    beta: { editor: options.editor ?? true, malleable: false },
    music,
    store,
    clientDir,
  });
  const server = createServer((request, response) => void handle(request, response));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  return `http://127.0.0.1:${address.port}`;
}

describe('music API', () => {
  afterEach(closeServers);

  it('lists the tracks without saying where their files are', async () => {
    const origin = await start();
    const response = await fetch(`${origin}/api/music`);
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(JSON.parse(text)).toEqual({
      tracks: [
        {
          id: 'calm',
          title: 'Calm morning',
          artist: 'Ada',
          durationMs: 90_000,
          license: 'CC0 1.0',
          licenseUrl: 'https://example.com/cc0',
        },
      ],
    });
    expect(text).not.toContain('secret-folder');
    expect(text).not.toContain('contentType');
  });

  it('lets the browser keep the list privately and revalidate it with a 304', async () => {
    const origin = await start();
    const first = await fetch(`${origin}/api/music`);
    expect(first.headers.get('cache-control')).toBe('private, no-cache');
    const again = await fetch(`${origin}/api/music`, { headers: { 'if-none-match': first.headers.get('etag') ?? '' } });
    expect(again.status).toBe(304);
  });

  it('serves a track with its content type and says it accepts ranges', async () => {
    const origin = await start();
    const response = await fetch(`${origin}/api/music/calm`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('audio/mpeg');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(BYTES);
  });

  it('answers a byte range with 206 and the matching content-range', async () => {
    const origin = await start();
    const response = await fetch(`${origin}/api/music/calm`, { headers: { range: 'bytes=5-9' } });
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 5-9/20');
    expect(response.headers.get('content-length')).toBe('5');
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe('56789');
  });

  it('answers an open-ended and a suffix range', async () => {
    const origin = await start();
    const open = await fetch(`${origin}/api/music/calm`, { headers: { range: 'bytes=15-' } });
    expect(open.headers.get('content-range')).toBe('bytes 15-19/20');
    const suffix = await fetch(`${origin}/api/music/calm`, { headers: { range: 'bytes=-3' } });
    expect(await suffix.text()).toBe('hij');
  });

  it('answers a range past the end with 416 and the size', async () => {
    const origin = await start();
    const response = await fetch(`${origin}/api/music/calm`, { headers: { range: 'bytes=40-50' } });
    expect(response.status).toBe(416);
    expect(response.headers.get('content-range')).toBe('bytes */20');
  });

  it('answers HEAD with the headers and no body', async () => {
    const origin = await start();
    const response = await fetch(`${origin}/api/music/calm`, { method: 'HEAD' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-length')).toBe('20');
    expect(await response.text()).toBe('');
  });
});

describe('music API: who may reach it, and when it exists', () => {
  afterEach(closeServers);

  it('answers an unknown or malformed track id with a JSON 404', async () => {
    const origin = await start();
    for (const id of ['gone', 'Calm', '..%2Fsecret']) {
      const response = await fetch(`${origin}/api/music/${id}`);
      expect(response.status).toBe(404);
      expect(response.headers.get('content-type')).toContain('application/json');
    }
  });

  it('refuses writes with 405', async () => {
    const origin = await start();
    for (const path of ['/api/music', '/api/music/calm']) {
      const response = await fetch(`${origin}${path}`, { method: 'POST', headers: { origin } });
      expect(response.status).toBe(405);
    }
  });

  it('sits behind sign-in like the rest of the API', async () => {
    const origin = await start({ closed: true });
    for (const path of ['/api/music', '/api/music/calm']) {
      const response = await fetch(`${origin}${path}`);
      expect(response.status).toBe(403);
      expect(await response.text()).not.toContain('calm');
    }
  });

  it('does not exist while the library is empty or the beta editor is off', async () => {
    for (const options of [{ empty: true }, { editor: false }]) {
      const origin = await start(options);
      expect((await fetch(`${origin}/api/music`)).status).toBe(404);
      expect((await fetch(`${origin}/api/music/calm`)).status).toBe(404);
    }
  });

  it('tells the client the library exists in GET /api/config, and says nothing when it does not', async () => {
    const on = await start();
    expect(await (await fetch(`${on}/api/config`)).json()).toMatchObject({ music: true });
    for (const options of [{ empty: true }, { editor: false }]) {
      const off = await start(options);
      expect(await (await fetch(`${off}/api/config`)).json()).not.toHaveProperty('music');
    }
  });
});
