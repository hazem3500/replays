import { infiniteQueryOptions, keepPreviousData } from '@tanstack/react-query';
import * as z from 'zod/mini';

import { LIBRARY_KEY, type LibraryEntry, type LibraryPage } from '../../shared/library-page.ts';
import { apiFetch } from '../api/request.ts';

const libraryPageSchema = z.object({
  entries: z.array(z.custom<LibraryEntry>()),
  hosts: z.array(z.string()),
  tags: z.array(z.string()),
  counts: z.intersection(z.record(z.string(), z.number()), z.object({ all: z.number() })),
  totals: z.object({ replays: z.number(), suites: z.number(), rows: z.number() }),
  next: z.exactOptional(z.string()),
  older: z.exactOptional(z.string()),
  emptyLibrary: z.boolean(),
  archived: z.boolean(),
}) satisfies z.ZodMiniType<LibraryPage>;

/** invariant: a host's HTML fallback page answering a data request is a failure, never an empty list. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export const libraryQuery = (request: string) =>
  infiniteQueryOptions({
    queryKey: [...LIBRARY_KEY, request],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ signal, pageParam }): Promise<LibraryPage> => {
      const params = new URLSearchParams(request);
      if (pageParam) params.set('cursor', pageParam);
      const response = await apiFetch(`replays?${params}`, { signal });
      if (!response.ok) throw new Error(`Replays failed to load (${response.status})`);
      const result = libraryPageSchema.safeParse(parseJson(await response.text()));
      if (!result.success) throw new Error('Replays library data is unavailable');
      return result.data;
    },
    getNextPageParam: (last) => last.next ?? last.older,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    gcTime: 60 * 60_000,
    retry: false,
  });
