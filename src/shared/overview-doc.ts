import { assertBlock, assertOverviewV2, type BlockV2, type BlockWriter, type OverviewSpecV2 } from './overview-v2.ts';
import { isRecord } from './validate.ts';

/**
 * The two-writer model for a replay's editable Overview (`<id>/overview.json`).
 *
 * - Every write carries the writer (`agent` or `human`) and may carry `ifRev`; a stale `ifRev` is a conflict (HTTP 409)
 *   and the caller re-reads and retries. Without `ifRev` a write is last-writer-wins, but pins still hold.
 * - A human edit marks the block `by: human` and pins it. An agent `set` replaces only unpinned agent blocks: pinned and
 *   human blocks stay where they were, and an agent block with a pinned block's id is skipped and reported in `kept`.
 * - An agent `patch` or `remove` of a pinned block is a conflict unless it sends `force: true`.
 */
export type OverviewWrite =
  | { op: 'set'; blocks: BlockV2[] }
  | { op: 'append'; block: BlockV2; after?: string }
  | { op: 'patch'; id: string; patch: Partial<BlockV2> }
  | { op: 'remove'; id: string };

export type OverviewWriteRequest = OverviewWrite & { writer: BlockWriter; ifRev?: number; force?: boolean };

export type OverviewWriteResult =
  | { ok: true; doc: OverviewSpecV2 & { rev: number }; kept: string[] }
  | { ok: false; conflict: 'stale' | 'pinned' | 'exists' | 'missing'; rev: number; id?: string };

const EMPTY: OverviewSpecV2 & { rev: number } = { version: 2, rev: 0, blocks: [] };

const isLocked = (block: BlockV2) => block.pinned === true || block.by === 'human';

function stamp(block: BlockV2, writer: BlockWriter): BlockV2 {
  if (writer === 'human') return { ...block, by: 'human', pinned: block.pinned ?? true };
  const { pinned: _pinned, ...rest } = block;
  return { ...rest, by: 'agent' };
}

function agentSet(current: readonly BlockV2[], incoming: readonly BlockV2[]) {
  const locked = new Map(current.flatMap((block, index) => (isLocked(block) ? [[block.id, index] as const] : [])));
  const kept = incoming.filter((block) => locked.has(block.id)).map((block) => block.id);
  const next = incoming.filter((block) => !locked.has(block.id)).map((block) => stamp(block, 'agent'));
  for (const index of locked.values()) {
    const block = current[index];
    if (block) next.splice(Math.min(index, next.length), 0, block);
  }
  return { blocks: next, kept };
}

/** Applies one write to the stored doc; pure, so the server, the CLI's dry run and the tests share it. */
export function applyOverviewWrite(stored: OverviewSpecV2 | undefined, request: OverviewWriteRequest): OverviewWriteResult {
  const doc = { ...EMPTY, ...stored, rev: stored?.rev ?? 0 };
  if (request.ifRev !== undefined && request.ifRev !== doc.rev) return { ok: false, conflict: 'stale', rev: doc.rev };
  const force = request.force === true;
  const at = (id: string) => doc.blocks.findIndex((block) => block.id === id);
  let blocks: BlockV2[];
  let kept: string[] = [];
  if (request.op === 'set') {
    if (request.writer === 'human' || force)
      blocks = request.blocks.map((block) => (request.writer === 'human' ? block : stamp(block, 'agent')));
    else ({ blocks, kept } = agentSet(doc.blocks, request.blocks));
  } else if (request.op === 'append') {
    if (at(request.block.id) !== -1) return { ok: false, conflict: 'exists', rev: doc.rev, id: request.block.id };
    const after = request.after === undefined ? -1 : at(request.after);
    blocks = [...doc.blocks];
    blocks.splice(after === -1 ? blocks.length : after + 1, 0, stamp(request.block, request.writer));
  } else {
    const index = at(request.id);
    const target = doc.blocks[index];
    if (!target) return { ok: false, conflict: 'missing', rev: doc.rev, id: request.id };
    if (request.writer === 'agent' && isLocked(target) && !force) return { ok: false, conflict: 'pinned', rev: doc.rev, id: request.id };
    blocks = [...doc.blocks];
    if (request.op === 'remove') blocks.splice(index, 1);
    else blocks[index] = stamp({ ...target, ...request.patch, id: target.id, type: target.type } as BlockV2, request.writer);
  }
  const next = { version: 2 as const, rev: doc.rev + 1, blocks };
  assertOverviewV2(next);
  return { ok: true, doc: next, kept };
}

/** Parses a write body; throws with a readable message for a 400. */
export function parseOverviewWrite(value: unknown): OverviewWriteRequest {
  if (!isRecord(value)) throw new Error('the write must be an object');
  const { op, writer, ifRev, force } = value;
  if (writer !== 'agent' && writer !== 'human') throw new Error('writer must be agent or human');
  if (ifRev !== undefined && !(Number.isInteger(ifRev) && Number(ifRev) >= 0)) throw new Error('ifRev must be a whole number');
  if (force !== undefined && typeof force !== 'boolean') throw new Error('force must be true or false');
  const base = { writer, ...(ifRev === undefined ? {} : { ifRev: Number(ifRev) }), ...(force ? { force: true } : {}) };
  if (op === 'set') {
    const spec = { version: 2, blocks: value.blocks };
    assertOverviewV2(spec, 'set');
    return { ...base, op, blocks: spec.blocks };
  }
  if (op === 'append') {
    assertBlock(value.block, 'block');
    return { ...base, op, block: value.block, ...(typeof value.after === 'string' ? { after: value.after } : {}) };
  }
  if ((op === 'patch' || op === 'remove') && typeof value.id === 'string') {
    if (op === 'remove') return { ...base, op, id: value.id };
    if (!isRecord(value.patch)) throw new Error('patch must be an object');
    return { ...base, op, id: value.id, patch: value.patch as Partial<BlockV2> };
  }
  throw new Error('op must be set, append, patch or remove (patch and remove need an id)');
}
