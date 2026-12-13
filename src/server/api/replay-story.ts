import { redactOverview } from '../../shared/overview.ts';
import { isRecord } from '../../shared/plugin-validation.ts';
import { lintStory, STORY_LIMITS } from '../../shared/story.ts';
import { appendNote, changedBlocks, pinnedConflicts, type StoredStory } from '../../shared/story-write.ts';
import { parseJsonBody, readBytes } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import { json, REVALIDATE } from '../http/respond.ts';
import { defineRoute } from '../http/route.ts';
import { readJson } from '../storage/index.ts';
import { REPLAY_ID } from './replays.ts';
import type { ApiServices } from './services.ts';

const JSON_TYPE = 'application/json; charset=utf-8';
const storyKey = (id: string) => `${id}/story.json`;
const sampleStoryKey = (id: string) => `${id}.story.md`;

function parseStored(value: unknown): StoredStory | undefined {
  if (!isRecord(value)) return;
  const { source, rev, pinned, by, at } = value;
  if (typeof source !== 'string' || typeof rev !== 'number' || typeof by !== 'string' || typeof at !== 'string') return;
  return { source, rev, by, at, pinned: Array.isArray(pinned) ? pinned.filter((id) => typeof id === 'string') : [] };
}

/**
 * A replay's story (Overview v2, docs/formats/overview.md): a text sidecar beside the immutable bundle.
 *
 *   GET  /api/replays/<id>/story         → 200 { story: { source, rev, pinned, by, at } | null }
 *   PUT  /api/replays/<id>/story         { source, rev } → 200 the saved story; 409 { story } when rev is stale or
 *                                        an agent save changes a pinned block; 400 { problems } when it does not parse
 *   POST /api/replays/<id>/story/notes   { at, text } → 200 the saved story (appends; never conflicts)
 *
 * `X-Story-Writer: person` marks a save from the UI: the blocks it changed become pinned. Anything else is an agent.
 * A committed sample may ship `sample/<id>.story.md` as revision 0. Writes need editing on, like the context route.
 */
export function replayStoryRoutes(services: ApiServices) {
  const { deployment, editing, redaction } = services;
  const { store } = deployment;

  async function current(id: string): Promise<StoredStory | undefined> {
    if (!(await store.locate(id))) throw new HttpError(404, 'replay not found');
    const stored = parseStored(await readJson(store.storage, storyKey(id)).catch(() => null));
    if (stored) return stored;
    const sample = (await store.samples.read(sampleStoryKey(id)).catch(() => undefined))?.toString('utf8');
    return sample ? { source: sample, rev: 0, pinned: [], by: 'sample', at: '' } : undefined;
  }

  function assertEditable() {
    if (!deployment.beta?.editor) throw new HttpError(404, 'not found');
    if (!editing.enabled) throw new HttpError(403, 'editing is turned off');
  }

  async function write(id: string, story: StoredStory) {
    await store.storage.write(storyKey(id), `${JSON.stringify(story)}\n`, { contentType: JSON_TYPE });
    return json(200, { story }, { cacheControl: REVALIDATE });
  }

  /** invariant: what is stored is what was linted, after the deployment's redaction rules. */
  const redacted = (source: string) => {
    const spec = redactOverview({ version: 2, format: 'story', source }, redaction);
    return spec.version === 2 ? spec.source : source;
  };

  return [
    defineRoute({
      method: 'GET',
      path: '/api/replays/:id/story',
      params: { id: REPLAY_ID },
      handler: async ({ params }) => json(200, { story: (await current(params.id)) ?? null }, { cacheControl: REVALIDATE }),
    }),
    defineRoute({
      method: 'PUT',
      path: '/api/replays/:id/story',
      params: { id: REPLAY_ID },
      async handler({ request, params, identity }) {
        assertEditable();
        const input = parseJsonBody((await readBytes(request, STORY_LIMITS.bytes + 1024)).toString('utf8'));
        if (!isRecord(input) || typeof input.source !== 'string' || typeof input.rev !== 'number')
          return json(400, { error: 'send { source, rev }' });
        const now = await current(params.id);
        if ((now?.rev ?? 0) !== input.rev) return json(409, { error: 'the story changed since you read it', story: now ?? null });
        const source = redacted(input.source);
        const problems = lintStory(source).filter((problem) => problem.severity === 'error');
        if (problems.length) return json(400, { error: 'the story does not parse', problems });
        const person = request.headers.get('x-story-writer') === 'person';
        const before = now?.source ?? '';
        const blocked = person ? [] : pinnedConflicts(before, source, now?.pinned ?? []);
        if (blocked.length)
          return json(409, { error: `a person edited ${blocked.join(', ')}; leave those blocks as they are`, story: now });
        const pinned = person ? [...new Set([...(now?.pinned ?? []), ...changedBlocks(before, source)])] : (now?.pinned ?? []);
        return write(params.id, { source, rev: input.rev + 1, pinned, by: identity.id, at: new Date().toISOString() });
      },
    }),
    defineRoute({
      method: 'POST',
      path: '/api/replays/:id/story/notes',
      params: { id: REPLAY_ID },
      async handler({ request, params, identity }) {
        assertEditable();
        const input = parseJsonBody((await readBytes(request, 4096)).toString('utf8'));
        if (!isRecord(input) || typeof input.at !== 'number' || typeof input.text !== 'string' || input.at < 0)
          return json(400, { error: 'send { at, text }' });
        const now = await current(params.id);
        const base = now?.source ?? '---\nstory: 1\n---\n';
        const person = request.headers.get('x-story-writer') === 'person';
        let source: string;
        try {
          source = appendNote(base, { at: input.at, text: redacted(input.text), by: person ? 'person' : 'agent' });
        } catch (error) {
          return json(400, { error: error instanceof Error ? error.message : String(error) });
        }
        const added = changedBlocks(base, source);
        const pinned = person ? [...new Set([...(now?.pinned ?? []), ...added])] : (now?.pinned ?? []);
        return write(params.id, { source, rev: (now?.rev ?? 0) + 1, pinned, by: identity.id, at: new Date().toISOString() });
      },
    }),
  ];
}
