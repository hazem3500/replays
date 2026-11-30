import { infiniteQueryOptions, keepPreviousData } from '@tanstack/react-query';

import { LIBRARY_KEY, type LibraryPage } from '../../shared/library-page.ts';
import { apiFetch } from '../api/request.ts';

export const libraryQuery = (request: string) =>
  infiniteQueryOptions({
    queryKey: [...LIBRARY_KEY, request],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ signal, pageParam }): Promise<LibraryPage> => {
      const params = new URLSearchParams(request);
      if (pageParam) params.set('cursor', pageParam);
      const response = await apiFetch(`replays?${params}`, { signal });
      if (!response.ok) throw new Error(`Replays failed to load (${response.status})`);
      const page = (await response.json()) as LibraryPage;
      if (!Array.isArray(page?.entries) || !page.totals) throw new Error('Replays library data is unavailable');
      return page;
    },
    getNextPageParam: (last) => last.next ?? last.older,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    gcTime: 60 * 60_000,
    retry: false,
  });
