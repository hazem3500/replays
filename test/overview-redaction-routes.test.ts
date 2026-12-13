import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { guideWhere } from '../src/client/viewer/overview/guide-step.ts';
import { createApp } from '../src/server/app.ts';
import { ReplayStore } from '../src/server/store.ts';
import { type OverviewSpec, redactOverview } from '../src/shared/overview.ts';
import { appDefaults, replay } from './fixtures.ts';

const EMAIL = 'jane.doe@example.com';
const TOKEN = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
const LEAK = new RegExp(`${EMAIL}|${TOKEN}`);

const guideOf = (...filters: string[]) => ({
  version: 1,
  blocks: [{ type: 'guide', steps: filters.map((filter) => ({ title: 'Look', tab: 'network', filter })) }],
});

const filtersIn = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.flatMap(filtersIn);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) => (key === 'filter' && typeof child === 'string' ? [child] : filtersIn(child)));
};

const suite = { version: 1, id: 'leaky', title: 'Leaky', createdAt: '2026-10-10T12:00:00.000Z' };
const run = (overview: unknown) => ({
  id: 'run-1',
  sequence: 1,
  label: 'Run',
  status: 'running',
  startedAt: '2026-10-10T12:01:00.000Z',
  overview,
});

const closeServer = (server: ReturnType<typeof createServer>) =>
  new Promise<void>((resolve) => {
    server.close(() => resolve());
  });

const send = (method: string, url: string, body: unknown) =>
  fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('guide step filters on every route that accepts an Overview', () => {
  const servers: Array<ReturnType<typeof createServer>> = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map(closeServer));
  });

  async function start() {
    const root = await mkdtemp(join(tmpdir(), 'replays-overview-'));
    const store = new ReplayStore(join(root, 'data'), join(root, 'sample'));
    const handle = createApp({ ...appDefaults(), store, clientDir: join(root, 'client') });
    const server = createServer((request, response) => void handle(request, response));
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('test server has no port');
    return { api: `http://127.0.0.1:${address.port}/api`, store };
  }

  it('cleans the filters of a registered run, on first registration and when it is registered again', async () => {
    const { api, store } = await start();
    expect((await send('PUT', `${api}/suites/leaky`, suite)).status).toBe(200);
    const first = await send('PUT', `${api}/suites/leaky/runs/run-1`, run(guideOf(EMAIL, TOKEN, 'failed')));
    expect(first.status).toBe(200);
    const again = await send('PUT', `${api}/suites/leaky/runs/run-1`, run(guideOf(`mail ${EMAIL}`)));
    expect(again.status).toBe(200);
    const stored = JSON.stringify(await store.loadSuite('leaky'));
    const served = await (await fetch(`${api}/suites/leaky?expand=runs`)).text();
    expect(stored).not.toMatch(LEAK);
    expect(served).not.toMatch(LEAK);
    expect(filtersIn(JSON.parse(stored))).toEqual(['mail [redacted]']);
  });

  it('keeps the filter keywords and plain search text of a registered run', async () => {
    const { api, store } = await start();
    await send('PUT', `${api}/suites/leaky`, suite);
    await send('PUT', `${api}/suites/leaky/runs/run-1`, run(guideOf('failed', 'slow', 'warn', 'clients')));
    expect(filtersIn(JSON.parse(JSON.stringify(await store.loadSuite('leaky'))))).toEqual(['failed', 'slow', 'warn', 'clients']);
  });

  it('cleans the Overview inside an uploaded replay bundle', async () => {
    const { api } = await start();
    const upload = await send('POST', `${api}/replays`, { ...replay('with-overview'), overview: guideOf(EMAIL, TOKEN, 'error') });
    expect(upload.status).toBe(201);
    const served = await (await fetch(`${api}/replays/with-overview`)).text();
    expect(served).not.toMatch(LEAK);
    expect(filtersIn(JSON.parse(served))).toContain('error');
  });

  it('cleans a spec stored before the filters were redacted at the moment it is drawn', () => {
    const legacy: OverviewSpec = {
      version: 1,
      blocks: [
        {
          type: 'guide',
          steps: [
            { title: 'Look', tab: 'network', filter: `${EMAIL} ${TOKEN}` },
            { title: 'Bad', tab: 'network', filter: 'failed' },
          ],
        },
      ],
    };
    const drawn = redactOverview(legacy);
    if (drawn.version !== 1) throw new Error('expected a v1 overview');
    const block = drawn.blocks[0];
    if (block?.type !== 'guide') throw new Error('expected a guide block');
    const [first, second] = block.steps;
    expect(first ? guideWhere(first) : '').not.toMatch(LEAK);
    expect(second?.filter).toBe('failed');
  });
});
