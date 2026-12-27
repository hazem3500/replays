import { type ContextType, type ReactNode, use, useState } from 'react';
import * as z from 'zod/mini';

import { useLocationSearch } from '../hooks/use-location-search.ts';
import { setSearch } from '../routing/navigate.ts';
import { clientRouter } from '../routing/client.ts';
import { CarriedFilters, type CarriedFilterValues, SharedFilters } from './carried-filters.ts';

const filterSchema = z.object({
  network: z.optional(
    z.object({
      status: z.enum(['all', 'focus', 'failed', 'slow', 'pending', '2xx', '3xx', '4xx', '5xx']),
      type: z.enum(['all', 'document', 'fetch', 'script', 'stylesheet', 'image', 'font', 'other']),
      text: z.string(),
      preflight: z.optional(z.boolean()),
      range: z.optional(z.object({ from: z.number(), to: z.number() })),
    }),
  ),
  consoleLevel: z.optional(z.enum(['all', 'focus', 'error', 'warn', 'info', 'debug'])),
  consoleText: z.optional(z.string()),
  performanceBlocking: z.optional(z.boolean()),
  performanceOrder: z.optional(z.enum(['worst', 'time'])),
  performanceRange: z.optional(z.object({ from: z.number(), to: z.number() })),
  comments: z.optional(z.enum(['all', 'open', 'resolved'])),
  networkTimeline: z.optional(z.boolean()),
  performanceTimeline: z.optional(z.boolean()),
});

function readInspectorFilters(search: string): { [K in keyof CarriedFilterValues]?: CarriedFilterValues[K] | undefined } {
  const raw = new URLSearchParams(search).get('filters');
  if (!raw) return {};
  try {
    const parsed = filterSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

function writeInspectorFilters(search: string, values: { [K in keyof CarriedFilterValues]?: CarriedFilterValues[K] | undefined }) {
  const params = new URLSearchParams(search);
  params.set('filters', JSON.stringify(values));
  return `?${params}`;
}

export function InspectorFilterLink({ children }: { children: ReactNode }) {
  const search = useLocationSearch();
  const values = readInspectorFilters(search);
  const carry = use(CarriedFilters);
  const [searches, setSearches] = useState<NonNullable<ContextType<typeof SharedFilters>>['searches']>({});
  return (
    <SharedFilters
      value={{
        values,
        searches,
        openSearch: (key, by) => setSearches((current) => ({ ...current, [key]: by })),
        write: (key, value) => {
          carry?.write(key, value);
          const current = clientRouter().latestLocation.searchStr;
          setSearch(writeInspectorFilters(current, { ...readInspectorFilters(current), [key]: value }));
        },
      }}
    >
      {children}
    </SharedFilters>
  );
}
