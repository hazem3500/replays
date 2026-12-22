import { queryOptions } from '@tanstack/react-query';

import type { MusicTrack } from '../shared/music.ts';
import { apiUrl } from './api/fetch.ts';

/** The audio of one library track (`GET /api/music/<id>`). */
export const musicTrackUrl = (id: string) => apiUrl(`music/${encodeURIComponent(id)}`);

/** `GET /api/music`: the host's tracks; a server without a library (or an older deploy) has none. */
async function fetchMusicTracks(signal?: AbortSignal): Promise<MusicTrack[]> {
  const response = await fetch(apiUrl('music'), signal ? { signal } : {});
  if (!response.ok) return [];
  const body = (await response.json().catch(() => undefined)) as { tracks?: MusicTrack[] } | undefined;
  return Array.isArray(body?.tracks) ? body.tracks : [];
}

/** The host's music library: it changes only with the deployment, so one read serves the page. */
export const musicTracksQuery = () =>
  queryOptions({
    queryKey: ['music-tracks'] as const,
    queryFn: ({ signal }) => fetchMusicTracks(signal),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
