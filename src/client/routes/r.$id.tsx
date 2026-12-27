import { createFileRoute } from '@tanstack/react-router';

import { viewerSearchSchema } from '../../shared/schemas/search.ts';
import { compareSearchParams } from '../compare/compare-search.ts';
import { editsQuery } from '../edits.ts';
import { replayQuery } from '../queries.ts';
import { hiddenReplayIds, shownReplays } from '../compare/visibility.ts';
import { parseCompareSearch } from '../compare/compare-search.ts';

/** A replay: playback (`/r/<id>`) and edit mode (`/r/<id>/edit`) share its bundle. */
export const Route = createFileRoute('/r/$id')({
  // why: the player, the suite workspace and plugin pages are browser-only; the server sends the document.
  ssr: false,
  validateSearch: (raw: Record<string, unknown>) => ({ ...viewerSearchSchema.parse(raw), ...compareSearchParams(raw) }),
  // why: started here (a hover may have started it already), never awaited: the page shows its skeleton meanwhile.
  loader: ({ context: { queryClient }, params, location }) => {
    const compare = parseCompareSearch(location.searchStr, params.id);
    const shown = shownReplays([{ id: params.id }, ...compare.with.map((id) => ({ id }))], hiddenReplayIds(location.searchStr));
    if (!shown.some((recording) => recording.id === params.id)) return;
    void queryClient.query(replayQuery(params.id)).catch(() => {});
    void queryClient.query(editsQuery(params.id)).catch(() => {});
  },
});
