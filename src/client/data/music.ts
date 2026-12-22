import { queryOptions } from '@tanstack/react-query';

import type { MusicTrack } from '../../shared/music.ts';
import { apiUrl } from '../api/fetch.ts';

/** The audio of one library track (`GET /api/music/<id>`). */
export const musicTrackUrl = (id: string) => apiUrl(`music/${encodeURIComponent(id)}`);

const isTrack = (value: unknown): value is MusicTrack =>
  typeof value === 'object' &&
  value !== null &&
  'id' in value &&
  typeof value.id === 'string' &&
  'title' in value &&
  typeof value.title === 'string';

/** `GET /api/music`: the host's tracks; a server without a library (or an older deploy) has none. */
async function fetchMusicTracks(signal?: AbortSignal): Promise<MusicTrack[]> {
  const response = await fetch(apiUrl('music'), signal ? { signal } : {});
  if (!response.ok) return [];
  const body: unknown = await response.json().catch(() => null);
  if (typeof body !== 'object' || body === null || !('tracks' in body) || !Array.isArray(body.tracks)) return [];
  return body.tracks.filter(isTrack);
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
