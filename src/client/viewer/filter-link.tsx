import { type ContextType, type ReactNode, use, useRef, useState } from 'react';
import * as z from 'zod/mini';

import { useLatest } from '../hooks/use-latest.ts';
import { useLeadingDebounce } from '../hooks/use-leading-debounce.ts';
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

type Values = { [K in keyof CarriedFilterValues]?: CarriedFilterValues[K] | undefined };

/** The address is rewritten at once, then at most this often while typing goes on, so a keystroke is not a navigation. */
const LINK_WRITE_MS = 250;
const SENT_KEPT = 8;

const canonical = (values: Values) => JSON.stringify(readInspectorFilters(writeInspectorFilters('', values)));

/** A time range is one recording's clock, so the next run starts without it. */
function withoutRanges(values: Values): Values {
  return { ...values, ...(values.network ? { network: { ...values.network, range: undefined } } : {}), performanceRange: undefined };
}

/**
 * The inspector's filters. The panels read them from here, updated the moment they change; the address follows a
 * moment later. invariant: the typed text never waits for the router, because a controlled input given its value late
 * loses the caret.
 */
export function InspectorFilterLink({ children }: { children: ReactNode }) {
  const search = useLocationSearch();
  const linked = canonical(readInspectorFilters(search));
  const carry = use(CarriedFilters);
  const [searches, setSearches] = useState<NonNullable<ContextType<typeof SharedFilters>>['searches']>({});
  const [held, setHeld] = useState(() => ({ seen: linked, values: readInspectorFilters(search), sent: [] as string[], epoch: 0 }));
  // why: a write waiting on the debounce belongs to the address it was typed against; another source replacing that address (Back, a run switch) bumps `epoch` and strands the wait.
  const epoch = useLatest(held.epoch);
  const pending = useRef<{ epoch: number; changes: Values }>({ epoch: 0, changes: {} });
  const debounce = useLeadingDebounce(LINK_WRITE_MS);
  let { values } = held;
  if (linked !== held.seen) {
    // why: an address this component wrote comes back through the router; only another source (Back, a run switch) replaces what was typed.
    const echo = held.sent.indexOf(linked);
    values = echo >= 0 ? held.values : readInspectorFilters(search);
    setHeld({ seen: linked, values, sent: echo >= 0 ? held.sent.slice(echo + 1) : [], epoch: echo >= 0 ? held.epoch : held.epoch + 1 });
  }
  const remember = (written: string) => setHeld((current) => ({ ...current, sent: [...current.sent, written].slice(-SENT_KEPT) }));
  const flush = () => {
    const { epoch: wrote, changes: changed } = pending.current;
    pending.current = { epoch: epoch.current, changes: {} };
    if (wrote !== epoch.current || !Object.keys(changed).length) return;
    const current = clientRouter().latestLocation.searchStr;
    const next = { ...readInspectorFilters(current), ...changed };
    if (canonical(next) !== canonical(readInspectorFilters(current))) remember(canonical(next));
    setSearch(writeInspectorFilters(current, next));
  };
  return (
    <SharedFilters
      value={{
        values,
        searches,
        openSearch: (key, by) => setSearches((current) => ({ ...current, [key]: by })),
        write: (key, value) => {
          carry?.write(key, value);
          setHeld((current) => ({ ...current, values: { ...current.values, [key]: value } }));
          pending.current = {
            epoch: held.epoch,
            changes: { ...(pending.current.epoch === held.epoch ? pending.current.changes : {}), [key]: value },
          };
          // why: typing is a stream of changes to a text, so it waits; a chip or toggle is one deliberate act and writes at once.
          const after: Values = { ...values, [key]: value };
          if (after.consoleText !== values.consoleText || after.network?.text !== values.network?.text) debounce.run(flush);
          else {
            debounce.cancel();
            flush();
          }
        },
        leaveRun: () => {
          debounce.cancel();
          flush();
          const next = withoutRanges(values);
          if (canonical(next) !== canonical(values))
            setHeld((current) => ({ ...current, values: next, sent: [...current.sent, canonical(next)].slice(-SENT_KEPT) }));
          const text = JSON.stringify(next);
          return text === '{}' ? null : text;
        },
      }}
    >
      {children}
    </SharedFilters>
  );
}
