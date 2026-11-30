import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { persistIndexQueries } from '../data/persist.ts';

export function useIndexPersistence(hydrated: boolean) {
  const client = useQueryClient();
  useEffect(() => {
    // why: the library's Activity boundary can hydrate after the document shell.
    if (hydrated) void persistIndexQueries(client);
  }, [client, hydrated]);
}
