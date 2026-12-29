import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { hiddenAfter, hiddenReplayIds, shownReplays, writeHiddenReplays } from '../compare/visibility.ts';
import { useLocationSearch } from './use-location-search.ts';
import { setSearch } from '../routing/navigate.ts';

export function useCompareVisibility(recordings: readonly { id: string }[]) {
  const search = useLocationSearch();
  const shown = shownReplays(recordings, hiddenReplayIds(search));
  const hidden = recordings.filter((recording) => !shown.includes(recording)).map((recording) => recording.id);
  const key = hidden.join(',');
  const client = useQueryClient();
  useEffect(() => {
    for (const id of key.split(',').filter(Boolean)) {
      void client.cancelQueries({ queryKey: ['replay', id], exact: true });
      void client.cancelQueries({ queryKey: ['edits', id], exact: true });
    }
  }, [client, key]);
  return {
    hidden,
    change: (ids: readonly string[]) => {
      const active = document.activeElement;
      const returning = active instanceof HTMLElement && active.closest('.ct-action, .ct-phone-fullscreen, .ct-hidden-chip') !== null;
      setSearch(writeHiddenReplays(location.search, hiddenAfter(hiddenReplayIds(location.search), recordings, ids)), { push: true });
      if (returning) requestAnimationFrame(() => document.querySelector<HTMLElement>('.ct-visibility-trigger')?.focus());
    },
  };
}
