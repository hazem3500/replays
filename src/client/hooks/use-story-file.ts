import { useQuery, useQueryClient } from '@tanstack/react-query';

import type { StoredStory } from '../../shared/story-write.ts';
import type { StoryProblem } from '../../shared/story.ts';
import { apiUrl } from '../api/fetch.ts';
import { fetchPage } from '../sign-in.tsx';

const storyKey = (id: string) => ['story', id] as const;
const storyUrl = (id: string, rest = '') => apiUrl(`replays/${encodeURIComponent(id)}/story${rest}`);

/** Why a save did not land: someone saved first (409, with their version) or the text has errors (400). */
export class StorySaveError extends Error {
  readonly status: number;
  readonly problems: readonly StoryProblem[];
  constructor(message: string, status: number, problems: readonly StoryProblem[] = []) {
    super(message);
    this.status = status;
    this.problems = problems;
  }
}

/** `GET /api/replays/<id>/story`: the story sidecar, or null when the replay has none. */
export function useStoryFile(id: string) {
  return useQuery({
    queryKey: storyKey(id),
    staleTime: 30_000,
    retry: false,
    queryFn: async ({ signal }): Promise<StoredStory | null> => {
      const response = await fetchPage(storyUrl(id), { signal });
      if (!response.ok) return null;
      const body = (await response.json()) as { story: StoredStory | null };
      return body.story;
    },
  }).data;
}

/** Saves as a person (the blocks changed become pinned) and adds notes at the playhead; both refresh the cache. */
export function useStoryWriter(id: string) {
  const queryClient = useQueryClient();
  const send = async (url: string, method: string, body: unknown) => {
    const response = await fetchPage(url, {
      method,
      headers: { 'content-type': 'application/json', 'x-story-writer': 'person' },
      body: JSON.stringify(body),
    });
    const reply = (await response.json().catch(() => ({}))) as { story?: StoredStory; error?: string; problems?: StoryProblem[] };
    if (!response.ok || !reply.story) throw new StorySaveError(reply.error ?? `story ${response.status}`, response.status, reply.problems);
    queryClient.setQueryData(storyKey(id), reply.story);
    return reply.story;
  };
  return {
    save: (source: string, rev: number) => send(storyUrl(id), 'PUT', { source, rev }),
    addNote: (at: number, text: string) => send(storyUrl(id, '/notes'), 'POST', { at, text }),
  };
}
