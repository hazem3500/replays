import { createFileRoute } from '@tanstack/react-router';

import { editsQuery } from '../edits.ts';
import { replayQuery } from '../queries.ts';
import { hiddenReplayIds } from '../compare/visibility.ts';

/** A run in its suite: the workspace (the parent route) shows it; its data starts here. */
export const Route = createFileRoute('/s/$suiteId/r/$replayId')({
  loader: ({ context: { queryClient }, params, location }) => {
    if (hiddenReplayIds(location.searchStr).includes(params.replayId)) return;
    void queryClient.query(replayQuery(params.replayId)).catch(() => {});
    void queryClient.query(editsQuery(params.replayId)).catch(() => {});
  },
});
