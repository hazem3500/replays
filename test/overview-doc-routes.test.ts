import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/server/app.ts';
import { ReplayStore } from '../src/server/store.ts';
import type { OverviewLayoutSpec } from '../src/shared/overview.ts';
import { isRecord } from '../src/shared/plugin-validation.ts';
import { appDefaults, replay } from './fixtures.ts';

const EMAIL = 'jane.doe@example.com';
const TOKEN = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
const QUERY_VALUE = 'hunter2secretvalue';
const URL_WITH_QUERY = `https://app.example.com/callback?code=${QUERY_VALUE}`;
const LEAK = new RegExp(`${EMAIL}|${TOKEN}|${QUERY_VALUE}`);

const card = (id: string, title = 'Look here') => ({ id, title, tab: 'network' as const });
const base = (revision = 0): OverviewLayoutSpec => ({
  version: 2,
  layout: 'review',
  revision,
  slots: {
    verdict: { id: 'verdict', result: 'fail', title: 'Checkout broke' },
    lookHere: [card('first'), card('second'), card('third')],
    timeline: { id: 'timeline', moments: [] },
  },
});

const closeServer = (server: ReturnType<typeof createServer>) =>
  new Promise<void>((resolve) => {
    server.close(() => resolve());
  });

const send = (method: string, url: string, body: unknown) =>
  fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

interface Reply {
  status: number;
  body: { spec?: OverviewLayoutSpec; error?: string };
}
const isBody = (value: unknown): value is Reply['body'] => isRecord(value);
const bodyOf = (value: unknown): Reply['body'] => (isBody(value) ? value : {});
const call = async (method: string, url: string, body: unknown): Promise<Reply> => {
  const response = await send(method, url, body);
  const parsed: unknown = await response.json();
  return { status: response.status, body: bodyOf(parsed) };
};

const readSpec = async (url: string): Promise<Reply['body']> => {
  const parsed: unknown = await (await fetch(url)).json();
  return bodyOf(parsed);
};

const dirty = (spec: OverviewLayoutSpec): OverviewLayoutSpec => ({
  ...spec,
  slots: {
    ...spec.slots,
    verdict: { id: 'verdict', result: 'fail', title: `Fails for ${EMAIL}`, summary: `${TOKEN} then ${URL_WITH_QUERY}` },
  },
});

const pin = async (url: string, id: string, revision: number) =>
  call('PATCH', `${url}/blocks/${id}`, { revision, by: 'human', set: { title: 'Mine' } });

describe('the living overview routes', () => {
  const servers: Array<ReturnType<typeof createServer>> = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map(closeServer));
  });

  async function start() {
    const root = await mkdtemp(join(tmpdir(), 'replays-overview-doc-'));
    const store = new ReplayStore(join(root, 'data'), join(root, 'sample'));
    const handle = createApp({ ...appDefaults(), store, clientDir: join(root, 'client') });
    const server = createServer((request, response) => void handle(request, response));
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('test server has no port');
    const api = `http://127.0.0.1:${address.port}/api`;
    expect((await send('POST', `${api}/replays`, replay('doc'))).status).toBe(201);
    const url = `${api}/replays/doc/overview`;
    const stored = async () => {
      const bytes = await store.storage.read('doc/overview.json');
      return bytes?.toString('utf8') ?? '';
    };
    return { url, stored, store };
  }

  describe('redaction before every write', () => {
    it('cleans a whole-document PUT', async () => {
      const { url, stored } = await start();
      const reply = await call('PUT', url, dirty(base()));
      expect(reply.status).toBe(200);
      expect(JSON.stringify(reply.body)).not.toMatch(LEAK);
      expect(await stored()).not.toMatch(LEAK);
      expect(await stored()).toContain('[redacted]');
    });

    it('cleans a block PATCH', async () => {
      const { url, stored } = await start();
      const reply = await call('PATCH', `${url}/blocks/verdict`, {
        revision: 0,
        by: 'agent',
        set: { result: 'fail', title: `Fails for ${EMAIL}`, summary: `${TOKEN} then ${URL_WITH_QUERY}` },
      });
      expect(reply.status).toBe(200);
      expect(JSON.stringify(reply.body)).not.toMatch(LEAK);
      expect(await stored()).not.toMatch(LEAK);
    });

    it('cleans a note', async () => {
      const { url, stored } = await start();
      const reply = await call('POST', `${url}/notes`, { at: 10, text: `${EMAIL} ${TOKEN} ${URL_WITH_QUERY}`, by: 'human' });
      expect(reply.status).toBe(201);
      expect(JSON.stringify(reply.body)).not.toMatch(LEAK);
      expect(await stored()).not.toMatch(LEAK);
    });
  });

  describe('concurrent writers', () => {
    it('lets one of two PUTs from the same revision win and answers the other with the current spec', async () => {
      const { url } = await start();
      const [a, b] = await Promise.all([call('PUT', url, base(0)), call('PUT', url, base(0))]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      const loser = a.status === 409 ? a : b;
      expect(loser.body.spec?.revision).toBe(1);
    });

    it('lets one of two PATCHes from the same revision win', async () => {
      const { url } = await start();
      const patch = (title: string) => call('PATCH', `${url}/blocks/verdict`, { revision: 0, by: 'agent', set: { result: 'fail', title } });
      const [a, b] = await Promise.all([patch('One'), patch('Two')]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
    });

    it('keeps every note when several arrive at once', async () => {
      const { url } = await start();
      const notes = await Promise.all([1, 2, 3, 4, 5].map((n) => call('POST', `${url}/notes`, { at: n, text: `note ${n}`, by: 'cli' })));
      expect(notes.map((reply) => reply.status)).toEqual([201, 201, 201, 201, 201]);
      const read = await readSpec(url);
      const titles = read.spec?.slots.timeline?.moments.map((moment) => moment.title).sort();
      expect(titles).toEqual(['note 1', 'note 2', 'note 3', 'note 4', 'note 5']);
      expect(read.spec?.revision).toBe(5);
    });

    it('does not overwrite the stored document when the storage read fails', async () => {
      const { url, store } = await start();
      expect((await call('PUT', url, base(0))).status).toBe(200);
      const read = store.storage.read.bind(store.storage);
      store.storage.read = (key) =>
        key === 'doc/overview.json' ? Promise.reject(Object.assign(new Error('disk is gone'), { code: 'EIO' })) : read(key);
      const failed = await send('POST', `${url}/notes`, { at: 1, text: 'lost', by: 'cli' });
      expect(failed.status).toBeGreaterThanOrEqual(500);
      store.storage.read = read;
      const after = await readSpec(url);
      expect(after.spec?.revision).toBe(1);
      expect(after.spec?.slots.timeline?.moments).toEqual([]);
    });

    it('falls back to a fresh document when the stored one is not valid JSON, and replaces it', async () => {
      const { url, store } = await start();
      await store.storage.write('doc/overview.json', '{not json');
      const reply = await call('PUT', url, base(0));
      expect(reply.status).toBe(200);
      expect(reply.body.spec?.revision).toBe(1);
    });
  });

  describe('pinned blocks survive a whole-document write', () => {
    it('puts a pinned block with an arbitrary top-level id back when the agent renames it', async () => {
      const { url } = await start();
      expect((await call('PUT', url, { ...base(0), slots: { verdict: { id: 'summary', result: 'fail', title: 'Broke' } } })).status).toBe(
        200,
      );
      expect((await pin(url, 'summary', 1)).status).toBe(200);
      const renamed = { version: 2, layout: 'review', revision: 2, slots: { verdict: { id: 'other', result: 'pass', title: 'Fine' } } };
      const reply = await call('PUT', url, renamed);
      expect(reply.status).toBe(200);
      expect(reply.body.spec?.slots.verdict).toMatchObject({ id: 'summary', title: 'Mine' });
    });

    it('puts a pinned top-level block back when the agent omits it', async () => {
      const { url } = await start();
      await call('PUT', url, { ...base(0), slots: { verdict: { id: 'summary', result: 'fail', title: 'Broke' } } });
      await pin(url, 'summary', 1);
      const reply = await call('PUT', url, { version: 2, layout: 'review', revision: 2, slots: {} });
      expect(reply.body.spec?.slots.verdict).toMatchObject({ id: 'summary', title: 'Mine' });
    });

    it('refuses with a 409 when a pinned card is renamed and the slot cannot hold both', async () => {
      const { url, stored } = await start();
      await call('PUT', url, base(0));
      await pin(url, 'second', 1);
      const before = await stored();
      const renamed = { ...base(2), slots: { ...base().slots, lookHere: [card('first'), card('renamed'), card('third')] } };
      const reply = await call('PUT', url, renamed);
      expect(reply.status).toBe(409);
      expect(reply.body.spec?.slots.lookHere?.map((item) => item.id)).toEqual(['first', 'second', 'third']);
      expect(await stored()).toBe(before);
    });

    it('puts a pinned moment back at its position when the agent drops it', async () => {
      const { url } = await start();
      await call('PUT', url, base(0));
      for (const n of [1, 2, 3]) await call('POST', `${url}/notes`, { at: n, text: `note ${n}`, by: 'human' });
      expect((await pin(url, 'note-2', 4)).status).toBe(200);
      const current = await readSpec(url);
      const moments = current.spec?.slots.timeline?.moments.filter((moment) => moment.id !== 'note-2');
      const reply = await call('PUT', url, { ...current.spec, slots: { ...current.spec?.slots, timeline: { id: 'timeline', moments } } });
      expect(reply.status).toBe(200);
      expect(reply.body.spec?.slots.timeline?.moments.map((moment) => moment.id)).toEqual(['note-1', 'note-2', 'note-3']);
    });
  });
});
