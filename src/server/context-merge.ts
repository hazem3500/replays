import type { ReplayContext } from '../shared/context.ts';

const INPUT_KEYS = ['capturedAt', 'app', 'test', 'sources', 'fields'] as const;
const OBJECT_KEYS = new Set(['app', 'test', 'fields']);

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** A context file's shape (`--context-file`): the stored block without `version`. */
export function contextInput(context?: ReplayContext): Json {
  if (!context) return {};
  const input: Json = { ...context };
  delete input.version;
  return input;
}

function sourceKey(source: unknown): string {
  if (!isObject(source)) return JSON.stringify(source);
  return `${String(source.provider)}\u0000${String(source.ref ?? source.url)}`;
}

/** One level of JSON merge patch (RFC 7386): `null` removes a key, anything else replaces it. */
function mergeObject(base: unknown, patch: Json): Json | undefined {
  const next: Json = isObject(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete next[key];
    else next[key] = value;
  }
  return Object.keys(next).length ? next : undefined;
}

/**
 * A merge of `patch` into `current`, in context file shape, for buildReplayContext to validate. `app`, `test` and
 * `fields` merge key by key (`null` removes one); `sources` are added, replacing one with the same provider and ref (or
 * url); a top-level `null` removes that part; `capturedAt` is kept unless given.
 */
export function mergeContextInput(current: ReplayContext | undefined, patch: unknown): Json {
  if (!isObject(patch)) throw new Error('the context patch must be a JSON object');
  const unknown = Object.keys(patch).filter((key) => !(INPUT_KEYS as readonly string[]).includes(key));
  if (unknown.length) throw new Error(`the context patch has unsupported keys: ${unknown.join(', ')}`);
  const next = contextInput(current);
  for (const key of INPUT_KEYS) {
    if (!(key in patch)) continue;
    const value = patch[key];
    if (value === null) delete next[key];
    else if (OBJECT_KEYS.has(key) && isObject(value)) {
      const merged = mergeObject(next[key], value);
      if (merged) next[key] = merged;
      else delete next[key];
    } else if (key === 'sources') {
      if (!Array.isArray(value)) throw new Error('context.sources must be an array');
      const incoming: unknown[] = value;
      const kept: unknown[] = Array.isArray(next.sources) ? next.sources : [];
      const added = new Set(incoming.map(sourceKey));
      next.sources = [...kept.filter((source) => !added.has(sourceKey(source))), ...incoming];
    } else next[key] = value;
  }
  return next;
}
