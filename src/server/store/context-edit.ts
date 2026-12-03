import { assertReplayContext, type ReplayContext } from '../../shared/context.ts';
import type { ReplayBundle } from '../../shared/replay.ts';
import { type ObjectStorage, readJson } from '../storage/index.ts';
import { contextKey } from './keys.ts';

const JSON_TYPE = 'application/json; charset=utf-8';

/** Who changed a replay's context after upload, and when. */
export interface ContextEditRecord {
  by: string;
  at: string;
}

/** `<id>/context.json`: the context the replay shows instead of the captured one; `null` shows none. */
export interface ContextEdit extends ContextEditRecord {
  context: ReplayContext | null;
}

/** invariant: an unreadable or invalid sidecar is ignored, so the captured context applies. */
export function parseContextEdit(value: unknown): ContextEdit | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const { context, by, at } = value as Record<string, unknown>;
  if (typeof by !== 'string' || typeof at !== 'string') return;
  if (context === null) return { context: null, by, at };
  try {
    assertReplayContext(context);
  } catch {
    return;
  }
  return { context, by, at };
}

export async function readContextEdit(storage: ObjectStorage, id: string): Promise<ContextEdit | undefined> {
  return parseContextEdit(await readJson(storage, contextKey(id)).catch(() => undefined));
}

export async function writeContextEdit(storage: ObjectStorage, id: string, edit: ContextEdit): Promise<void> {
  await storage.write(contextKey(id), `${JSON.stringify(edit)}\n`, { contentType: JSON_TYPE });
}

/** The bundle as the viewer shows it: the edited context in place of the captured one. */
export function withContextEdit(bundle: ReplayBundle, edit: ContextEdit | undefined): ReplayBundle {
  if (!edit) return bundle;
  const next: ReplayBundle = { ...bundle };
  if (edit.context) next.context = edit.context;
  else delete next.context;
  return next;
}
