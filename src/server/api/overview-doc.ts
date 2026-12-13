import {
  assertOverviewLayout,
  layoutBlockIds,
  OVERVIEW_LAYOUT_LIMITS,
  type OverviewAuthor,
  type OverviewLayoutSpec,
} from '../../shared/overview.ts';
import { isRecord } from '../../shared/plugin-validation.ts';
import { parseJsonBody, readBytes } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import { json, REVALIDATE } from '../http/respond.ts';
import { defineRoute } from '../http/route.ts';
import { REPLAY_ID } from './replays.ts';
import type { ApiServices } from './services.ts';

const JSON_TYPE = 'application/json; charset=utf-8';
const BLOCK_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SLOT_IDS = new Set(['verdict', 'hero', 'changes', 'timeline']);
const EMPTY: OverviewLayoutSpec = { version: 2, layout: 'review', slots: {} };
const key = (id: string) => `${id}/overview.json`;

type Block = Record<string, unknown> & { id: string };
type Found = { block: Block; put: (next: Block) => void };

const isBlock = (value: unknown): value is Block => isRecord(value) && typeof value.id === 'string';

/** The arrays nested one level inside a slot (a slot that is a list, or one that holds lists). */
function listsIn(value: unknown): unknown[][] {
  if (Array.isArray(value)) return [value];
  return isRecord(value) ? Object.values(value).filter((item): item is unknown[] => Array.isArray(item)) : [];
}

/** Every block in the spec, by id, with a way to put a changed copy back in its place. */
function locate(spec: OverviewLayoutSpec, id: string): Found | undefined {
  for (const [name, value] of Object.entries(spec.slots)) {
    if (isBlock(value) && value.id === id) return { block: value, put: (next) => Object.assign(spec.slots, { [name]: next }) };
    for (const list of listsIn(value)) {
      const index = list.findIndex((item) => isBlock(item) && item.id === id);
      const item = list[index];
      if (isBlock(item)) return { block: item, put: (next) => void (list[index] = next) };
    }
  }
}

/** invariant: blocks a person edited survive an agent's whole-document write; the agent's copy of them is dropped. */
function keepPinned(current: OverviewLayoutSpec, incoming: OverviewLayoutSpec): OverviewLayoutSpec {
  const next = structuredClone(incoming);
  const pinned = current.pinned ?? [];
  for (const id of pinned) {
    const kept = locate(current, id);
    if (!kept) continue;
    const there = locate(next, id);
    if (there) there.put(structuredClone(kept.block));
    else if (SLOT_IDS.has(id)) Object.assign(next.slots, { [id]: structuredClone(kept.block) });
  }
  return { ...next, pinned: [...new Set([...pinned, ...(next.pinned ?? [])])] };
}

const author = (value: unknown): OverviewAuthor => (value === 'human' || value === 'cli' ? value : 'agent');

async function body(request: Request) {
  const value = parseJsonBody((await readBytes(request, OVERVIEW_LAYOUT_LIMITS.bytes)).toString('utf8'));
  if (!isRecord(value)) throw new HttpError(400, 'body must be an object');
  return value;
}

const stale = (current: OverviewLayoutSpec, revision: unknown) => revision !== (current.revision ?? 0);

const invalid = (error: unknown) =>
  json(400, { error: 'invalid overview', message: error instanceof Error ? error.message : String(error) });

interface Docs {
  read: (id: string) => Promise<OverviewLayoutSpec>;
  save: (id: string, spec: OverviewLayoutSpec, status?: number) => Promise<Response>;
}

function docsOf({ store }: Pick<ApiServices['deployment'], 'store'>): Docs {
  return {
    async read(id) {
      if (!(await store.locate(id))) throw new HttpError(404, 'replay not found');
      let stored: unknown;
      try {
        stored = JSON.parse((await store.storage.read(key(id)))?.toString('utf8') ?? 'null');
      } catch {
        stored = null;
      }
      try {
        assertOverviewLayout(stored);
        return stored;
      } catch {
        const bundle = await store.load(id);
        return bundle?.overview?.version === 2 ? bundle.overview : EMPTY;
      }
    },
    async save(id, spec, status = 200) {
      const next = { ...spec, revision: (spec.revision ?? 0) + 1 };
      try {
        assertOverviewLayout(next);
      } catch (error) {
        return invalid(error);
      }
      await store.storage.write(key(id), `${JSON.stringify(next)}\n`, { contentType: JSON_TYPE });
      return json(status, { spec: next }, { cacheControl: REVALIDATE });
    },
  };
}

function getRoute({ read }: Docs) {
  return defineRoute({
    method: 'GET',
    path: '/api/replays/:id/overview',
    params: { id: REPLAY_ID },
    async handler({ params }) {
      const spec = await read(params.id);
      return json(200, { spec: spec === EMPTY ? null : spec }, { cacheControl: REVALIDATE });
    },
  });
}

function putRoute({ read, save }: Docs) {
  return defineRoute({
    method: 'PUT',
    path: '/api/replays/:id/overview',
    params: { id: REPLAY_ID },
    async handler({ request, params }) {
      const incoming = await body(request);
      const current = await read(params.id);
      if (stale(current, incoming.revision)) return json(409, { error: 'stale revision', spec: current });
      try {
        assertOverviewLayout(incoming);
      } catch (error) {
        return invalid(error);
      }
      return save(params.id, { ...keepPinned(current, incoming), revision: current.revision ?? 0 });
    },
  });
}

function patchRoute({ read, save }: Docs) {
  return defineRoute({
    method: 'PATCH',
    path: '/api/replays/:id/overview/blocks/:block',
    params: { id: REPLAY_ID, block: BLOCK_ID },
    async handler({ request, params }) {
      const input = await body(request);
      const current = structuredClone(await read(params.id));
      if (stale(current, input.revision)) return json(409, { error: 'stale revision', spec: current });
      const by = author(input.by);
      const pinned = new Set(current.pinned ?? []);
      if (by !== 'human' && pinned.has(params.block) && input.force !== true)
        return json(409, { error: 'a person edited this block; send force: true to replace it', spec: current });
      if (!isRecord(input.set)) throw new HttpError(400, 'set must be an object');
      const { id: _ignored, ...fields } = input.set;
      const found = locate(current, params.block);
      if (found) found.put({ ...found.block, ...fields, id: params.block });
      else if (SLOT_IDS.has(params.block)) Object.assign(current.slots, { [params.block]: { ...fields, id: params.block } });
      else throw new HttpError(404, `no block ${params.block}; ids: ${layoutBlockIds(current).join(', ')}`);
      if (by === 'human') pinned.add(params.block);
      return save(params.id, { ...current, pinned: [...pinned] });
    },
  });
}

function noteRoute({ read, save }: Docs) {
  return defineRoute({
    method: 'POST',
    path: '/api/replays/:id/overview/notes',
    params: { id: REPLAY_ID },
    async handler({ request, params }) {
      const input = await body(request);
      if (typeof input.at !== 'number' || !Number.isFinite(input.at) || input.at < 0) throw new HttpError(400, 'at must be a time in ms');
      if (typeof input.text !== 'string' || !input.text.trim()) throw new HttpError(400, 'text must be a sentence');
      const current = structuredClone(await read(params.id));
      const timeline = current.slots.timeline ?? { id: 'timeline', moments: [] };
      const taken = new Set(timeline.moments.map((moment) => moment.id));
      let n = timeline.moments.length + 1;
      while (taken.has(`note-${n}`)) n += 1;
      const by = author(input.by) === 'agent' ? 'cli' : author(input.by);
      timeline.moments.push({
        id: `note-${n}`,
        title: input.text.trim().slice(0, OVERVIEW_LAYOUT_LIMITS.title),
        at: Math.round(input.at),
        by,
      });
      // invariant: a note is an append, so it skips the revision check that whole-document writes need.
      return save(params.id, { ...current, slots: { ...current.slots, timeline } }, 201);
    },
  });
}

/**
 * The layout overview as a living document, beside the immutable bundle in `<id>/overview.json`.
 *
 *   GET   /api/replays/<id>/overview                  → 200 { spec | null }
 *   PUT   /api/replays/<id>/overview                  a whole spec with `revision` → 200, or 409 { spec } when stale
 *   PATCH /api/replays/<id>/overview/blocks/<block>   { revision, by, set: {...} } → 200, or 409 (stale, or a pinned block)
 *   POST  /api/replays/<id>/overview/notes            { at, text, by } → 201; appends, so it never conflicts
 *
 * Each write bumps `revision`. A person's patch pins the block; agents then cannot change it without `force: true`.
 */
export function overviewDocRoutes(services: ApiServices) {
  const docs = docsOf(services.deployment);
  return [getRoute(docs), putRoute(docs), patchRoute(docs), noteRoute(docs)];
}
