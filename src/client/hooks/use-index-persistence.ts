import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { persistIndexQueries } from '../data/persist.ts';

export function useIndexPersistence() {
  const client = useQueryClient();
  useEffect(() => {
    // why: the first render must use the server's data, before restoring newer lists from IndexedDB.
    void persistIndexQueries(client);
  }, [client]);
}
