import { createServer } from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/server/app.ts';
import { migrateStore } from '../src/server/migrate.ts';
import { MemoryStorage } from '../src/server/storage/index.ts';
import { ReplayStore } from '../src/server/store.ts';
import type { ReplayBundle } from '../src/shared/replay.ts';
import { appDefaults, replay } from './fixtures.ts';
import { JSON_TYPE } from './migrate-fixtures.ts';

const servers: Array<ReturnType<typeof createServer>> = [];
const closeServer = (server: ReturnType<typeof createServer>) => new Promise<void>((resolve) => server.close(() => resolve()));

async function start() {
  const root = await mkdtemp(join(tmpdir(), 'replays-video-tracks-'));
  const store = new ReplayStore(join(root, 'data'), join(root, 'sample'));
  const handle = createApp({ ...appDefaults(), store, clientDir: join(root, 'client') });
  const server = createServer((request, response) => void handle(request, response));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('test server has no port');
  return { origin: `http://127.0.0.1:${address.port}`, store };
}

const withDesktop = (): ReplayBundle => ({
  ...replay(),
  meta: { ...replay().meta, videos: [{ id: 'desktop', label: 'Desktop', kind: 'desktop', offset: -250 }] },
});

describe('replay video track routes', () => {
  afterEach(() => Promise.all(servers.splice(0).map(closeServer)));

  it('stores a declared track once and refuses to replace it', async () => {
    const { origin, store } = await start();
    await store.save(withDesktop());
    const endpoint = `${origin}/api/replays/test-replay/videos/desktop`;

    expect((await fetch(endpoint, { method: 'PUT', body: 'first' })).status).toBe(201);
    expect((await fetch(endpoint, { method: 'PUT', body: 'second' })).status).toBe(409);
  });

  it('refuses a track the replay does not declare', async () => {
    const { origin, store } = await start();
    await store.save(withDesktop());

    expect((await fetch(`${origin}/api/replays/test-replay/videos/phone`, { method: 'PUT', body: 'x' })).status).toBe(404);
  });

  it('refuses a track for a replay that was never uploaded', async () => {
    const { origin } = await start();

    expect((await fetch(`${origin}/api/replays/missing-replay/videos/desktop`, { method: 'PUT', body: 'x' })).status).toBe(404);
  });

  it('serves a byte range of a stored track so the player can seek', async () => {
    const { origin, store } = await start();
    await store.save(withDesktop());
    const endpoint = `${origin}/api/replays/test-replay/videos/desktop`;
    await fetch(endpoint, { method: 'PUT', body: 'mp4-bytes' });

    const response = await fetch(endpoint, { headers: { range: 'bytes=4-' } });
    expect(response.status).toBe(206);
    expect(response.headers.get('content-type')).toBe('video/mp4');
    await expect(response.text()).resolves.toBe('bytes');
  });

  it('answers not found for a track that has not been uploaded yet', async () => {
    const { origin, store } = await start();
    await store.save(withDesktop());

    expect((await fetch(`${origin}/api/replays/test-replay/videos/desktop`, { method: 'HEAD' })).status).toBe(404);
  });

  it('accepts a video-only replay and serves it back without a tab recording', async () => {
    const { origin } = await start();
    const upload = await fetch(`${origin}/api/replays`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...withDesktop(), events: [] }),
    });

    expect(upload.status).toBe(201);
    await expect((await fetch(`${origin}/api/replays/test-replay`)).json()).resolves.toMatchObject({ events: [] });
  });
});

describe('migrating video tracks', () => {
  it('treats recorded video tracks as source video: dropped by default, copied by opt-in for an unchanged bundle', async () => {
    const source = new MemoryStorage();
    await source.write('plain/replay.json', JSON.stringify(replay('plain')), JSON_TYPE);
    await source.write('plain/video-desktop.mp4', 'desktop pixels');
    const dropped = new MemoryStorage();
    await migrateStore({ from: source, to: dropped });
    expect(await dropped.read('plain/video-desktop.mp4')).toBeUndefined();
    const copied = new MemoryStorage();
    await migrateStore({ from: source, to: copied, sourceVideo: 'copy-if-unchanged' });
    expect((await copied.read('plain/video-desktop.mp4'))?.toString()).toBe('desktop pixels');
  });
});
