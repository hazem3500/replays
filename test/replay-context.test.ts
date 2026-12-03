import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/server/app.ts';
import { MemoryStorage } from '../src/server/storage/index.ts';
import { ReplayStore } from '../src/server/store.ts';
import { appDefaults, replay } from './fixtures.ts';

const servers: Array<ReturnType<typeof createServer>> = [];
const close = (server: ReturnType<typeof createServer>) => new Promise<void>((resolve) => server.close(() => resolve()));
const read = async (response: Response): Promise<unknown> => response.json();

const captured = {
  version: 1 as const,
  capturedAt: '2026-10-06T00:00:00.000Z',
  app: { name: 'Focus', environment: 'staging' },
  sources: [{ provider: 'github', ref: 'acme/web#12', url: 'https://github.com/acme/web/issues/12', label: 'acme/web#12' }],
};

async function start(options: { beta?: boolean; editing?: boolean } = {}) {
  const { beta = true, editing } = options;
  const root = await mkdtemp(join(tmpdir(), 'replays-context-'));
  const store = new ReplayStore(new MemoryStorage(), join(root, 'sample'));
  const handle = createApp({
    ...appDefaults(),
    beta: { editor: beta, malleable: false },
    ...(editing === undefined ? {} : { editing: { enabled: editing } }),
    store,
    clientDir: root,
  });
  const server = createServer((request, response) => void handle(request, response));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  const origin = `http://127.0.0.1:${address.port}`;
  await store.save({ ...replay('demo'), context: captured });
  await store.save(replay('plain'));
  const url = (id = 'demo') => `${origin}/api/replays/${id}/context`;
  const headers = { origin, 'content-type': 'application/json', 'x-dev-user': 'ada@example.com' };
  const send = (method: string, body?: unknown, id?: string) =>
    fetch(url(id), { method, headers, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
  return { origin, store, url, send, get: (id?: string) => fetch(url(id), { headers }) };
}

describe('replay context API', () => {
  afterEach(async () => {
    await Promise.all(servers.splice(0).map(close));
  });

  it('shows the captured context until it is edited', async () => {
    const { get } = await start();
    expect(await read(await get())).toEqual({ context: captured, edited: null });
    expect(await read(await get('plain'))).toEqual({ context: null, edited: null });
  });

  it('replaces the context, keeps the bundle as uploaded and serves the new one', async () => {
    const { send, get, origin, store } = await start();
    const response = await send('PUT', { app: { name: 'Track' }, fields: { suite: 'smoke' } });
    expect(response.status).toBe(200);
    const body = { context: { version: 1, capturedAt: captured.capturedAt, app: { name: 'Track' }, fields: { suite: 'smoke' } } };
    expect(await read(response)).toMatchObject({ ...body, edited: { by: 'ada@example.com' } });
    expect(await read(await get())).toMatchObject(body);
    expect(await read(await fetch(`${origin}/api/replays/demo`))).toMatchObject({ context: captured });
    expect((await store.summary('demo'))?.sources).toBeUndefined();
  });

  it('merges a patch: objects key by key, sources by provider and ref, null removes', async () => {
    const { send } = await start();
    const response = await send('PATCH', {
      app: { environment: null, version: '2.1.0' },
      test: { case: 'checkout' },
      sources: [{ provider: 'github', ref: 'acme/web#13' }],
    });
    expect(response.status).toBe(200);
    const merged = await read(response);
    expect(merged).toHaveProperty('context.app', { name: 'Focus', version: '2.1.0' });
    expect(merged).toHaveProperty('context.test', { case: 'checkout' });
    expect(merged).toHaveProperty('context.sources', [
      captured.sources[0],
      { provider: 'github', ref: 'acme/web#13', url: 'https://github.com/acme/web/issues/13', label: 'acme/web#13' },
    ]);
    const cleared = await read(await send('PATCH', { sources: null, test: null }));
    expect(cleared).not.toHaveProperty('context.sources');
    expect(cleared).not.toHaveProperty('context.test');
  });

  it('clears the context', async () => {
    const { send, get } = await start();
    expect(await read(await send('DELETE'))).toMatchObject({ context: null, edited: { by: 'ada@example.com' } });
    expect(await read(await get())).toMatchObject({ context: null });
  });

  it('refuses what an upload would refuse', async () => {
    const { send } = await start();
    const unknown = await send('PUT', { app: { name: 'x' }, secret: 1 });
    expect(unknown.status).toBe(400);
    const refused = await read(unknown);
    expect(refused).toMatchObject({ error: 'invalid replay context' });
    expect(JSON.stringify(refused)).toContain('secret');
    expect((await send('PUT', { sources: [{ provider: 'nope', ref: 'x' }] })).status).toBe(400);
    expect((await send('PATCH', [])).status).toBe(400);
    expect((await send('PUT', { fields: { blob: 'x'.repeat(17 * 1024) } })).status).toBe(413);
  });

  it('follows the edits API: editor off, editing off, samples and missing replays', async () => {
    const off = await start({ beta: false });
    expect((await off.send('PUT', {})).status).toBe(404);
    expect((await off.get()).status).toBe(200);
    const disabled = await start({ editing: false });
    expect((await disabled.send('DELETE')).status).toBe(403);
    const { send } = await start();
    expect((await send('PUT', {}, 'missing')).status).toBe(404);
  });

  it('refuses sources that are not an array instead of dropping them', async () => {
    const { send, get } = await start();
    for (const method of ['PUT', 'PATCH']) {
      const response = await send(method, { sources: 'github' });
      expect(response.status).toBe(400);
      expect(JSON.stringify(await read(response))).toContain('sources must be an array');
    }
    expect(await read(await get())).toEqual({ context: captured, edited: null });
  });

  it('validates the context that is written, after the URL privacy pass', async () => {
    const { send, get } = await start();
    const response = await send('PUT', { sources: [{ provider: 'url', url: 'https://example.com/app?token=abc&keep=1' }] });
    expect(response.status).toBe(200);
    const stored = JSON.stringify(await read(await get()));
    expect(stored).toContain('example.com/app');
    expect(stored).not.toContain('token=abc');
  });

  it("does not parse the bundle for the viewer's unedited read, only when the context is needed", async () => {
    const { store, url, get } = await start();
    const load = vi.spyOn(store, 'load');
    const headers = { 'x-dev-user': 'ada@example.com' };
    expect(await read(await fetch(`${url()}?only=edited`, { headers }))).toEqual({ context: null, edited: null });
    expect(load).not.toHaveBeenCalled();
    expect(await read(await get())).toEqual({ context: captured, edited: null });
    expect(load).toHaveBeenCalledTimes(1);
    await store.setContext('demo', null, 'ada@example.com');
    load.mockClear();
    expect(await read(await fetch(`${url()}?only=edited`, { headers }))).toMatchObject({
      context: null,
      edited: { by: 'ada@example.com' },
    });
    expect(await get().then((r) => r.status)).toBe(200);
    expect(load).not.toHaveBeenCalled();
  });
});
