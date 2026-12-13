import {
  assertOverviewLayout,
  layoutBlockIds,
  OVERVIEW_LAYOUT_LIMITS,
  type OverviewAuthor,
  type OverviewLayoutSpec,
  redactOverview,
} from '../../shared/overview.ts';
import { isRecord } from '../../shared/plugin-validation.ts';
import type { RedactionRules } from '../../shared/redaction.ts';
import { ObjectExistsError, PreconditionFailedError } from '../storage/types.ts';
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
const docKey = (id: string) => `${id}/overview.json`;

type Block = Record<string, unknown> & { id: string };
/** Where a block sits: a whole slot, or a list inside a slot (`key` names the list when the slot is an object). */
type Place = { slot: string; key?: string; index?: number };
type Found = { block: Block; place: Place; put: (next: Block) => void };

const isBlock = (value: unknown): value is Block => isRecord(value) && typeof value.id === 'string';

/** The arrays nested one level inside a slot (a slot that is a list, or one that holds lists), with their key. */
function listsIn(value: unknown): Array<[string | undefined, unknown[]]> {
  if (Array.isArray(value)) return [[undefined, value]];
  return isRecord(value) ? Object.entries(value).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1])) : [];
}

/** Every block in the spec, by id, with a way to put a changed copy back in its place. */
function locate(spec: OverviewLayoutSpec, id: string): Found | undefined {
  for (const [slot, value] of Object.entries(spec.slots)) {
    if (isBlock(value) && value.id === id)
      return { block: value, place: { slot }, put: (next) => Object.assign(spec.slots, { [slot]: next }) };
    for (const [key, list] of listsIn(value)) {
      const index = list.findIndex((item) => isBlock(item) && item.id === id);
      const item = list[index];
      if (isBlock(item)) return { block: item, place: { slot, ...(key && { key }), index }, put: (next) => void (list[index] = next) };
    }
  }
}

/** Puts a block back where it was: its slot, or its list position (clamped when the list got shorter). */
function restore(spec: OverviewLayoutSpec, from: OverviewLayoutSpec, { block, place }: Found) {
  const slots = spec.slots;
  if (!isRecord(slots)) return;
  if (place.index === undefined) {
    slots[place.slot] = structuredClone(block);
    return;
  }
  let holder: unknown = slots[place.slot];
  if (place.key !== undefined) {
    if (!isRecord(holder)) {
      const original = isRecord(from.slots) ? from.slots[place.slot] : undefined;
      holder = { id: isBlock(original) ? original.id : place.slot };
      slots[place.slot] = holder;
    }
    const fields: Record<string, unknown> = isRecord(holder) ? holder : {};
    if (!Array.isArray(fields[place.key])) fields[place.key] = [];
    holder = fields[place.key];
  } else if (!Array.isArray(holder)) {
    holder = [];
    slots[place.slot] = holder;
  }
  const list: unknown[] = Array.isArray(holder) ? holder : [];
  list.splice(Math.min(place.index, list.length), 0, structuredClone(block));
}

/**
 * invariant: blocks a person edited survive an agent's whole-document write; the agent's copy of them is dropped, and one
 * it omitted or renamed returns to its original slot or list position.
 */
function keepPinned(current: OverviewLayoutSpec, incoming: OverviewLayoutSpec): OverviewLayoutSpec {
  const next = structuredClone(incoming);
  const pinned = current.pinned ?? [];
  for (const id of pinned) {
    const kept = locate(current, id);
    if (!kept) continue;
    const there = locate(next, id);
    if (there) there.put(structuredClone(kept.block));
    else restore(next, current, kept);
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

/** A write lost a race: the stored document changed between the read and the write. */
class Conflict extends Error {}

/** A spec as read, with the stored object's version when there is one, so the write can name what it started from. */
interface Loaded {
  spec: OverviewLayoutSpec;
  version: string | undefined;
  stored: boolean;
}

const NOTE_ATTEMPTS = 5;

interface Docs {
  read: (id: string) => Promise<Loaded>;
  /** Writes `spec` (redacted, revalidated, revision bumped) only if the stored object is still the one read; else throws Conflict. */
  save: (id: string, spec: OverviewLayoutSpec, from: Loaded, status?: number) => Promise<Response>;
  conflict: (id: string, error: string) => Promise<Response>;
}

function docsOf({ store }: Pick<ApiServices['deployment'], 'store'>, redaction: RedactionRules): Docs {
  const clean = (spec: OverviewLayoutSpec) => {
    const redacted = redactOverview(spec, redaction);
    if (redacted.version !== 2) throw new Error('overview must be a layout spec');
    return redacted;
  };
  const read = async (id: string): Promise<Loaded> => {
    if (!(await store.locate(id))) throw new HttpError(404, 'replay not found');
    const info = await store.storage.stat(docKey(id));
    const bytes = info ? await store.storage.read(docKey(id)) : undefined;
    const version = bytes ? info?.version : undefined;
    let stored: unknown = null;
    if (bytes) {
      try {
        stored = JSON.parse(bytes.toString('utf8'));
      } catch {
        stored = null;
      }
    }
    try {
      assertOverviewLayout(stored);
      return { spec: clean(stored), version, stored: true };
    } catch {
      const bundle = await store.load(id);
      const fallback = bundle?.overview?.version === 2 ? bundle.overview : EMPTY;
      return { spec: fallback, version, stored: false };
    }
  };
  return {
    read,
    async save(id, spec, from, status = 200) {
      let next: OverviewLayoutSpec;
      try {
        next = { ...spec, revision: (spec.revision ?? 0) + 1 };
        assertOverviewLayout(next);
        next = clean(next);
        assertOverviewLayout(next);
      } catch (error) {
        return invalid(error);
      }
      const condition = from.version === undefined ? { createOnly: true } : { ifVersion: from.version };
      try {
        await store.storage.write(docKey(id), `${JSON.stringify(next)}\n`, { contentType: JSON_TYPE, ...condition });
      } catch (error) {
        if (error instanceof PreconditionFailedError || error instanceof ObjectExistsError) throw new Conflict();
        throw error;
      }
      return json(status, { spec: next }, { cacheControl: REVALIDATE });
    },
    async conflict(id, error) {
      const { spec } = await read(id);
      return json(409, { error, spec });
    },
  };
}

/** Runs a write; losing the race to another writer is a 409 carrying the document as it now stands. */
async function guarded({ conflict }: Docs, id: string, write: () => Promise<Response>) {
  try {
    return await write();
  } catch (error) {
    if (error instanceof Conflict) return conflict(id, 'changed concurrently; retry from this spec');
    throw error;
  }
}

function getRoute({ read }: Docs) {
  return defineRoute({
    method: 'GET',
    path: '/api/replays/:id/overview',
    params: { id: REPLAY_ID },
    async handler({ params }) {
      const { spec, stored } = await read(params.id);
      return json(200, { spec: stored || spec !== EMPTY ? spec : null }, { cacheControl: REVALIDATE });
    },
  });
}

function putRoute(docs: Docs) {
  const { read, save } = docs;
  return defineRoute({
    method: 'PUT',
    path: '/api/replays/:id/overview',
    params: { id: REPLAY_ID },
    async handler({ request, params }) {
      const incoming = await body(request);
      const loaded = await read(params.id);
      const { spec: current } = loaded;
      if (stale(current, incoming.revision)) return json(409, { error: 'stale revision', spec: current });
      try {
        assertOverviewLayout(incoming);
      } catch (error) {
        return invalid(error);
      }
      const merged = { ...keepPinned(current, incoming), revision: current.revision ?? 0 };
      try {
        assertOverviewLayout(merged);
      } catch {
        return json(409, { error: 'a block a person edited cannot be removed or renamed; keep it in place', spec: current });
      }
      return guarded(docs, params.id, () => save(params.id, merged, loaded));
    },
  });
}

function patchRoute(docs: Docs) {
  const { read, save } = docs;
  return defineRoute({
    method: 'PATCH',
    path: '/api/replays/:id/overview/blocks/:block',
    params: { id: REPLAY_ID, block: BLOCK_ID },
    async handler({ request, params }) {
      const input = await body(request);
      const loaded = await read(params.id);
      const current = structuredClone(loaded.spec);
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
      return guarded(docs, params.id, () => save(params.id, { ...current, pinned: [...pinned] }, loaded));
    },
  });
}

function noteRoute(docs: Docs) {
  const { read, save, conflict } = docs;
  return defineRoute({
    method: 'POST',
    path: '/api/replays/:id/overview/notes',
    params: { id: REPLAY_ID },
    async handler({ request, params }) {
      const input = await body(request);
      if (typeof input.at !== 'number' || !Number.isFinite(input.at) || input.at < 0) throw new HttpError(400, 'at must be a time in ms');
      if (typeof input.text !== 'string' || !input.text.trim()) throw new HttpError(400, 'text must be a sentence');
      const by = author(input.by) === 'agent' ? 'cli' : author(input.by);
      const text = input.text.trim().slice(0, OVERVIEW_LAYOUT_LIMITS.title);
      // invariant: a note is an append, so it needs no revision from the caller; it is re-applied to the latest document
      // until its write lands on the version it read.
      for (let attempt = 0; attempt < NOTE_ATTEMPTS; attempt += 1) {
        const loaded = await read(params.id);
        const current = structuredClone(loaded.spec);
        const timeline = current.slots.timeline ?? { id: 'timeline', moments: [] };
        const taken = new Set(timeline.moments.map((moment) => moment.id));
        let n = timeline.moments.length + 1;
        while (taken.has(`note-${n}`)) n += 1;
        timeline.moments.push({ id: `note-${n}`, title: text, at: Math.round(input.at), by });
        try {
          return await save(params.id, { ...current, slots: { ...current.slots, timeline } }, loaded, 201);
        } catch (error) {
          if (!(error instanceof Conflict)) throw error;
        }
      }
      return conflict(params.id, 'changed concurrently; retry');
    },
  });
}

/**
 * The layout overview as a living document, beside the immutable bundle in `<id>/overview.json`.
 *
 *   GET   /api/replays/<id>/overview                  → 200 { spec | null }
 *   PUT   /api/replays/<id>/overview                  a whole spec with `revision` → 200, or 409 { spec } when stale
 *   PATCH /api/replays/<id>/overview/blocks/<block>   { revision, by, set: {...} } → 200, or 409 (stale, or a pinned block)
 *   POST  /api/replays/<id>/overview/notes            { at, text, by } → 201; appends to the latest document, 409 only after repeated races
 *
 * Each write is redacted with the deployment's rules, then lands only if the stored object is still the version it read
 * (a lost race is a 409 with the current spec). Each write bumps `revision`. A person's patch pins the block; agents then cannot change it without `force: true`.
 */
export function overviewDocRoutes(services: ApiServices) {
  const docs = docsOf(services.deployment, services.redaction);
  return [getRoute(docs), putRoute(docs), patchRoute(docs), noteRoute(docs)];
}
