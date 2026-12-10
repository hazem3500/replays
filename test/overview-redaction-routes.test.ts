import { createServer } from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { guideWhere } from '../src/client/viewer/overview/guide-step.ts';
import { createApp } from '../src/server/app.ts';
import { ReplayStore } from '../src/server/store.ts';
import { type OverviewGuideBlock, type OverviewSpec, redactOverview } from '../src/shared/overview.ts';
import { appDefaults, replay } from './fixtures.ts';

const servers: Array<ReturnType<typeof createServer>> = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

const EMAIL = 'jane.doe@example.com';
const TOKEN = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
const guideOf = (...filters: string[]): OverviewSpec => ({
  version: 1,
  blocks: [{ type: 'guide', steps: filters.map((filter) => ({ title: 'Look', tab: 'network', filter })) } as OverviewGuideBlock],
});
const filtersOf = (spec: OverviewSpec | undefined) =>
  (spec?.blocks.find((block): block is OverviewGuideBlock => block.type === 'guide')?.steps ?? []).map((step) => step.filter);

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

const send = (method: string, url: string, body: unknown) =>
  fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const run = (overview: OverviewSpec) => ({
  id: 'run-1',
  sequence: 1,
  label: 'Run',
  status: 'running',
  startedAt: '2026-10-10T12:01:00.000Z',
  overview,
});
const suite = { version: 1, id: 'leaky', title: 'Leaky', createdAt: '2026-10-10T12:00:00.000Z' };

describe('guide step filters on every route that accepts an Overview', () => {
  it('cleans the filters of a registered run, on first registration and when it is registered again', async () => {
    const { api, store } = await start();
    expect((await send('PUT', `${api}/suites/leaky`, suite)).status).toBe(200);
    const first = await send('PUT', `${api}/suites/leaky/runs/run-1`, run(guideOf(EMAIL, TOKEN, 'Failed', 'slow', 'clients')));
    expect(first.status).toBe(200);
    const again = await send('PUT', `${api}/suites/leaky/runs/run-1`, run(guideOf(`mail ${EMAIL}`)));
    expect(again.status).toBe(200);
    const stored = JSON.stringify(await store.loadSuite('leaky'));
    const served = await (await fetch(`${api}/suites/leaky?expand=runs`)).text();
    for (const text of [stored, served]) {
      expect(text).not.toContain(EMAIL);
      expect(text).not.toContain(TOKEN);
    }
    const after = (await store.loadSuite('leaky'))?.runs[0]?.overview;
    expect(filtersOf(after)).toEqual(['mail [redacted]']);
  });

  it('keeps the filter keywords and plain search text of a registered run', async () => {
    const { api, store } = await start();
    await send('PUT', `${api}/suites/leaky`, suite);
    await send('PUT', `${api}/suites/leaky/runs/run-1`, run(guideOf('Failed', 'slow', 'warning', 'clients')));
    expect(filtersOf((await store.loadSuite('leaky'))?.runs[0]?.overview)).toEqual(['Failed', 'slow', 'warning', 'clients']);
  });

  it('cleans the Overview inside an uploaded replay bundle', async () => {
    const { api } = await start();
    const upload = await send('POST', `${api}/replays`, { ...replay('with-overview'), overview: guideOf(EMAIL, TOKEN, 'error') });
    expect(upload.status).toBe(201);
    const stored = await (await fetch(`${api}/replays/with-overview`)).text();
    expect(stored).not.toContain(EMAIL);
    expect(stored).not.toContain(TOKEN);
    expect(filtersOf((JSON.parse(stored) as { overview: OverviewSpec }).overview)).toContain('error');
  });

  it('cleans a run registered straight on the store, for hosts that skip the HTTP route', async () => {
    const { store } = await start();
    await store.registerSuite('direct', { version: 1, id: 'direct', title: 'Direct', createdAt: '2026-10-10T12:00:00.000Z' });
    await store.registerRun('direct', 'run-1', run(guideOf(EMAIL, TOKEN)) as never);
    expect(JSON.stringify(await store.loadSuite('direct'))).not.toMatch(new RegExp(`${EMAIL}|${TOKEN}`));
  });

  it('cleans a spec stored before the filters were redacted at the moment it is drawn', () => {
    const legacy = guideOf(`${EMAIL} ${TOKEN}`, 'failed');
    const drawn = redactOverview(legacy);
    const [first, second] = (drawn.blocks[0] as OverviewGuideBlock).steps;
    expect(guideWhere(first!)).not.toMatch(new RegExp(`${EMAIL}|${TOKEN}`));
    expect(second?.filter).toBe('failed');
  });
});
