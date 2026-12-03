import { buildReplayContext } from '../../capture/context.ts';
import { sanitizeUrlFields } from '../../capture/sanitize.ts';
import { MAX_CONTEXT_BYTES, type ReplayContext } from '../../shared/context.ts';
import { mergeContextInput } from '../context-merge.ts';
import { parseJsonBody, readBytes } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import { json, REVALIDATE } from '../http/respond.ts';
import { defineRoute } from '../http/route.ts';
import { type ContextEdit, readContextEdit } from '../store/context-edit.ts';
import { REPLAY_ID } from './replays.ts';
import type { ApiServices } from './services.ts';

type Shown = { context: ReplayContext | null; edited: { by: string; at: string } | null };

function shown(captured: ReplayContext | undefined, edit: ContextEdit | undefined): Shown {
  if (!edit) return { context: captured ?? null, edited: null };
  return { context: edit.context, edited: { by: edit.by, at: edit.at } };
}

/**
 * A replay's context block, changed after upload. Bundles stay immutable: the change lives in `<id>/context.json`
 * (store.ts) and the viewer shows it in place of the captured block.
 *
 *   GET    /api/replays/<id>/context  → 200 { context | null, edited: { by, at } | null }
 *   PUT    /api/replays/<id>/context  a context file's JSON (`--context-file`) → 200, the same shape
 *   PATCH  /api/replays/<id>/context  a partial one, merged (context-merge.ts) → 200
 *   DELETE /api/replays/<id>/context  shows no context → 200
 *
 * Writes follow the edits API (edits-routes.ts): 404 without the beta editor, 403 while editing is turned off. Input
 * gets the upload checks: the 16 KB cap, source providers, the deployment's context schema and the URL privacy pass.
 */
export function replayContextRoutes(services: ApiServices) {
  const { deployment, editing, redaction } = services;
  const { store } = deployment;

  async function current(id: string) {
    const bundle = await store.load(id);
    if (!bundle) throw new HttpError(404, 'replay not found');
    return { bundle, edit: await readContextEdit(store.storage, id) };
  }

  function assertEditable() {
    if (!deployment.beta?.editor) throw new HttpError(404, 'not found');
    if (!editing.enabled) throw new HttpError(403, 'editing is turned off');
  }

  async function save(request: Request, id: string, by: string, merge: boolean) {
    assertEditable();
    const input = parseJsonBody((await readBytes(request, MAX_CONTEXT_BYTES)).toString('utf8'));
    const { bundle, edit } = await current(id);
    const now = edit ? edit.context : bundle.context;
    let context: ReplayContext;
    try {
      const value = merge ? mergeContextInput(now ?? undefined, input) : input;
      context = buildReplayContext(value, now?.capturedAt ?? bundle.meta.capturedAt, {
        sources: deployment.sources,
        ...(deployment.contextSchema ? { schema: deployment.contextSchema } : {}),
      });
    } catch (error) {
      return json(400, { error: 'invalid replay context', message: error instanceof Error ? error.message : String(error) });
    }
    const saved = await store.setContext(id, sanitizeUrlFields(context, redaction), by);
    return json(200, shown(bundle.context, saved), { cacheControl: REVALIDATE });
  }

  return [
    defineRoute({
      method: 'GET',
      path: '/api/replays/:id/context',
      params: { id: REPLAY_ID },
      async handler({ params }) {
        const { bundle, edit } = await current(params.id);
        return json(200, shown(bundle.context, edit), { cacheControl: REVALIDATE });
      },
    }),
    defineRoute({
      method: 'PUT',
      path: '/api/replays/:id/context',
      params: { id: REPLAY_ID },
      handler: ({ request, params, identity }) => save(request, params.id, identity.id, false),
    }),
    defineRoute({
      method: 'PATCH',
      path: '/api/replays/:id/context',
      params: { id: REPLAY_ID },
      handler: ({ request, params, identity }) => save(request, params.id, identity.id, true),
    }),
    defineRoute({
      method: 'DELETE',
      path: '/api/replays/:id/context',
      params: { id: REPLAY_ID },
      async handler({ params, identity }) {
        assertEditable();
        const { bundle } = await current(params.id);
        const saved = await store.setContext(params.id, null, identity.id);
        return json(200, shown(bundle.context, saved), { cacheControl: REVALIDATE });
      },
    }),
  ];
}
