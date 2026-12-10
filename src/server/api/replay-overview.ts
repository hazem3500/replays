import { parseOverviewWrite } from '../../shared/overview-doc.ts';
import { parseJsonBody, readBytes } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import { json, REVALIDATE } from '../http/respond.ts';
import { defineRoute } from '../http/route.ts';
import { readOverviewDoc, writeOverviewDoc } from '../store/overview-doc.ts';
import { REPLAY_ID } from './replays.ts';
import type { ApiServices } from './services.ts';

const MAX_BODY = 64 * 1024;

/**
 * A replay's editable Overview (v2 blocks), stored beside the immutable bundle in `<id>/overview.json`:
 *
 *   GET   /api/replays/<id>/overview                → 200 { overview | null }
 *   PUT   /api/replays/<id>/overview                { writer, ifRev?, force?, blocks } → 200 { overview, kept }
 *   POST  /api/replays/<id>/overview/blocks         { writer, ifRev?, block, after? } → 200
 *   PATCH /api/replays/<id>/overview/blocks/<bid>   { writer, ifRev?, force?, patch } → 200
 *   DELETE /api/replays/<id>/overview/blocks/<bid>  { writer, ifRev?, force? } → 200
 *
 * 409 answers a stale `ifRev`, an agent touching a pinned block, an append with a taken id; the body carries the
 * current `rev` so the writer re-reads and retries (overview-doc.ts holds the rules).
 */
export function replayOverviewRoutes(services: ApiServices) {
  const { store } = services.deployment;

  async function exists(id: string) {
    if (!(await store.locate(id))) throw new HttpError(404, 'replay not found');
  }

  async function write(request: Request, id: string, shape: (body: Record<string, unknown>) => Record<string, unknown>) {
    await exists(id);
    const text = (await readBytes(request, MAX_BODY)).toString('utf8');
    const raw: unknown = text.trim() ? parseJsonBody(text) : {};
    let parsed;
    try {
      parsed = parseOverviewWrite(shape(typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}));
    } catch (error) {
      return json(400, { error: 'invalid overview write', message: error instanceof Error ? error.message : String(error) });
    }
    let result;
    try {
      result = await writeOverviewDoc(store.storage, id, parsed);
    } catch (error) {
      return json(400, { error: 'invalid overview', message: error instanceof Error ? error.message : String(error) });
    }
    if (!result.ok) return json(result.conflict === 'missing' ? 404 : 409, { error: `overview ${result.conflict}`, ...result });
    return json(200, { overview: result.doc, kept: result.kept }, { cacheControl: REVALIDATE });
  }

  const BLOCK = { id: REPLAY_ID, blockId: /^[a-z0-9][a-z0-9-]{0,39}$/ };
  return [
    defineRoute({
      method: 'GET',
      path: '/api/replays/:id/overview',
      params: { id: REPLAY_ID },
      async handler({ params }) {
        await exists(params.id);
        const { doc } = await readOverviewDoc(store.storage, params.id);
        return json(200, { overview: doc ?? null }, { cacheControl: REVALIDATE });
      },
    }),
    defineRoute({
      method: 'PUT',
      path: '/api/replays/:id/overview',
      params: { id: REPLAY_ID },
      handler: ({ request, params }) => write(request, params.id, (body) => ({ ...body, op: 'set' })),
    }),
    defineRoute({
      method: 'POST',
      path: '/api/replays/:id/overview/blocks',
      params: { id: REPLAY_ID },
      handler: ({ request, params }) => write(request, params.id, (body) => ({ ...body, op: 'append' })),
    }),
    defineRoute({
      method: 'PATCH',
      path: '/api/replays/:id/overview/blocks/:blockId',
      params: BLOCK,
      handler: ({ request, params }) => write(request, params.id, (body) => ({ ...body, op: 'patch', id: params.blockId })),
    }),
    defineRoute({
      method: 'DELETE',
      path: '/api/replays/:id/overview/blocks/:blockId',
      params: BLOCK,
      handler: ({ request, params }) => write(request, params.id, (body) => ({ ...body, op: 'remove', id: params.blockId })),
    }),
  ];
}
