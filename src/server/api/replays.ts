import { personMatch } from '../../shared/people.ts';
import { isProfileId } from '../../shared/profiles.ts';
import { isReplayTag, type ReplayFilters } from '../../shared/replay.ts';
import { readBytes } from '../http/body.ts';
import { compressed, json, text } from '../http/respond.ts';
import { defineRoute } from '../http/route.ts';
import { decorateSummary, forMeQuery } from '../people.ts';
import { applyIndexFilters } from '../summary-fields.ts';
import { listLibraryPage } from './library.ts';
import type { ApiServices } from './services.ts';

export const REPLAY_ID = /[a-z0-9][a-z0-9-]{0,79}/;
const VIDEO_TRACK_ID = /[a-z0-9][a-z0-9-]{0,39}/;
/** why: a desktop recording at 15 fps runs far longer than a tab's session.mp4 before it reaches this size. */
const MAX_VIDEO_TRACK_BYTES = 200 * 1024 * 1024;

export function replayFilters(params: URLSearchParams): ReplayFilters {
  const filters: ReplayFilters = {};
  const q = params.get('q')?.trim().slice(0, 200);
  if (q) filters.q = q;
  const host = params.get('host')?.trim().slice(0, 253);
  if (host) filters.host = host;
  if (['1', 'true'].includes(params.get('errors') ?? '')) filters.errors = true;
  const source = params.get('source');
  if (source === 'agent' || source === 'human') filters.source = source;
  const tag = params.get('tag');
  if (isReplayTag(tag)) filters.tag = tag;
  const profile = params.get('profile') ?? params.get('purpose');
  if (isProfileId(profile)) filters.profile = profile;
  return filters;
}

/** The replay list (`GET /api/replays`), a replay's MP4 upload (`PUT /api/replays/<id>/video`) and its video tracks (`PUT /api/replays/<id>/videos/<track>`). */
export function replayRoutes(services: ApiServices) {
  const { deployment, registry } = services;
  const roles = registry.people?.value.roles;
  return [
    defineRoute({
      method: 'GET',
      path: '/api/replays',
      async handler({ request, url, identity: user }) {
        const filters = replayFilters(url.searchParams);
        if (url.searchParams.get('library') === '1') {
          const page = await listLibraryPage(services, url.searchParams, user, filters);
          return compressed(request, 200, JSON.stringify(page));
        }
        const me = forMeQuery(registry, url.searchParams, user);
        // invariant: core filters (store.ts) run before the plugins' `api.indexFilter`s.
        const summaries = applyIndexFilters(registry.indexFilters, url.searchParams, await deployment.store.list(filters));
        const body = me
          ? summaries.flatMap((summary) => {
              const reason = personMatch(summary.people, me, roles);
              return reason ? [{ ...decorateSummary(registry, summary), reason }] : [];
            })
          : summaries.map((summary) => decorateSummary(registry, summary));
        return compressed(request, 200, JSON.stringify(body));
      },
    }),
    defineRoute({
      method: 'PUT',
      path: '/api/replays/:id/video',
      params: { id: REPLAY_ID },
      async handler({ request, params, trace }) {
        if (!(await deployment.store.locate(params.id))) return text(404, 'upload the replay before its video');
        const video = await readBytes(request, 100 * 1024 * 1024);
        trace({ 'http.request.body.size': video.byteLength });
        await deployment.store.saveVideo(params.id, video);
        return json(201, { id: params.id });
      },
    }),
    defineRoute({
      method: 'PUT',
      path: '/api/replays/:id/videos/:track',
      params: { id: REPLAY_ID, track: VIDEO_TRACK_ID },
      async handler({ request, params, trace }) {
        // invariant: only tracks the bundle declares in meta.videos are stored, so nothing unlisted is kept.
        const bundle = await deployment.store.load(params.id);
        if (!bundle?.meta.videos?.some((video) => video.id === params.track))
          return text(404, 'upload a replay that lists this video track first');
        const video = await readBytes(request, MAX_VIDEO_TRACK_BYTES);
        trace({ 'http.request.body.size': video.byteLength, 'replay.video_track': params.track });
        await deployment.store.saveVideo(params.id, video, params.track);
        return json(201, { id: params.id, track: params.track });
      },
    }),
  ];
}
