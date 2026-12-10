import { useQuery, useQueryClient } from '@tanstack/react-query';

import { assertOverviewV2, type BlockV2, type OverviewSpecV2 } from '../../shared/overview-v2.ts';
import { apiUrl } from '../api/fetch.ts';
import { notify } from '../toast.ts';

type Doc = (OverviewSpecV2 & { rev: number }) | null;

const docUrl = (id: string) => apiUrl(`replays/${encodeURIComponent(id)}/overview`);
const STRINGS = {
  conflict: 'Someone changed this Overview while you were editing. Showing their version.',
  failed: 'The Overview change was not saved.',
};

/**
 * `GET /api/replays/<id>/overview`: the stored, editable Overview, or null when nobody saved one. Edits from this
 * panel are human writes: optimistic, sent with the revision they started from, and on a 409 the stored doc wins.
 */
export function useOverviewDoc(replayId: string) {
  const queryClient = useQueryClient();
  const key = ['overview-doc', replayId] as const;
  const query = useQuery({
    queryKey: key,
    retry: false,
    staleTime: 10_000,
    queryFn: async ({ signal }): Promise<Doc> => {
      const response = await fetch(docUrl(replayId), { signal });
      if (!response.ok) return null;
      const body = (await response.json()) as { overview?: unknown };
      if (!body.overview) return null;
      assertOverviewV2(body.overview);
      return { ...body.overview, rev: body.overview.rev ?? 0 };
    },
  });
  const save = async (blocks: BlockV2[]) => {
    const before = queryClient.getQueryData<Doc>(key);
    const rev = before?.rev ?? 0;
    queryClient.setQueryData<Doc>(key, { version: 2, rev, blocks });
    const response = await fetch(docUrl(replayId), {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ writer: 'human', ifRev: rev, blocks }),
    }).catch(() => undefined);
    if (response?.ok) {
      const body = (await response.json()) as { overview: OverviewSpecV2 & { rev: number } };
      queryClient.setQueryData<Doc>(key, body.overview);
      return;
    }
    notify(response?.status === 409 ? STRINGS.conflict : STRINGS.failed);
    await queryClient.invalidateQueries({ queryKey: key });
  };
  return { doc: query.data ?? null, loaded: !query.isPending, save };
}
