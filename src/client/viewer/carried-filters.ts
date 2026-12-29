import { createContext, use, useId, useState } from 'react';

import type { LevelFilter } from './console/model.ts';
import type { NetworkFilter } from './network/model.ts';

/** The inspector filters a suite keeps while the person moves between its runs. */
export interface CarriedFilterValues {
  network: NetworkFilter;
  consoleLevel: LevelFilter;
  consoleText: string;
  performanceBlocking: boolean;
  performanceOrder: 'worst' | 'time';
  performanceRange: { from: number; to: number } | undefined;
  comments: 'all' | 'open' | 'resolved';
  networkTimeline: boolean;
  performanceTimeline: boolean;
}

export interface FilterCarry {
  read: <K extends keyof CarriedFilterValues>(key: K) => CarriedFilterValues[K] | undefined;
  write: <K extends keyof CarriedFilterValues>(key: K, value: CarriedFilterValues[K]) => void;
}

/** One suite visit's filters; a run's panels start from them and write back every change. */
export function createFilterCarry(): FilterCarry {
  const values: Partial<CarriedFilterValues> = {};
  return {
    read: (key) => values[key],
    write: (key, value) => {
      values[key] = value;
    },
  };
}

const same = <T>(value: T): T => value;

/** For a filter that belongs to one recording: the next run starts without it. */
export const forgotten = (): undefined => undefined;

/** A panel's search field: which panel it belongs to, so split columns open and close one search together. */
export type SearchKey = 'network' | 'console';

/** Closed, opened by this column (it takes focus and plays the opening motion), or shown because it is already open. */
export type SearchState = 'closed' | 'opened' | 'restored';

/** Split compare columns: their panels read and write one set of filters instead of one each. */
export const SharedFilters = createContext<
  | {
      values: { [K in keyof CarriedFilterValues]?: CarriedFilterValues[K] | undefined };
      write: FilterCarry['write'];
      /** Per panel, the column that opened its search, or null once it closes. */
      searches: Partial<Record<SearchKey, string | null>>;
      openSearch: (key: SearchKey, by: string | null) => void;
      /**
       * Settles the pending address write and returns the filters (JSON) the next run starts from: the same, less the
       * time ranges, which belong to the recording they were picked on. Null when none are left.
       */
      leaveRun: () => string | null;
    }
  | undefined
>(undefined);

/** Absent outside a suite: a lone replay's filters live and end with its panels. */
export const CarriedFilters = createContext<FilterCarry | undefined>(undefined);

/**
 * A panel filter that outlives the run (a suite run swap remounts the viewer). `carry` picks what the next run starts
 * from (the Network time range belongs to one recording, so it is not carried).
 */
export function useCarriedFilter<K extends keyof CarriedFilterValues>(
  key: K,
  initial: CarriedFilterValues[K],
  carry: (value: CarriedFilterValues[K]) => CarriedFilterValues[K] = same,
) {
  const store = use(CarriedFilters);
  const shared = use(SharedFilters);
  const [own, setOwn] = useState(() => store?.read(key) ?? initial);
  const value = shared ? (shared.values[key] ?? initial) : own;
  const update = (next: CarriedFilterValues[K]) => {
    if (shared) shared.write(key, next);
    else setOwn(next);
    store?.write(key, carry(next));
  };
  return [value, update] as const;
}

/**
 * Whether a panel's search field shows. In split compare columns it is one search: opening or closing it in any column
 * does so in every column, and only the column that opened it takes focus. `text` is the panel's search text, so a
 * search carried over from the previous run shows its field at once.
 */
export function usePanelSearch(key: SearchKey, text: string) {
  const shared = use(SharedFilters);
  const column = useId();
  const [own, setOwn] = useState<SearchState>(text ? 'restored' : 'closed');
  if (!shared) return { state: own, open: () => setOwn('opened'), close: () => setOwn('closed') };
  const by = shared.searches[key];
  const shown = by === undefined ? Boolean(text) : by !== null;
  const state: SearchState = !shown ? 'closed' : by === column ? 'opened' : 'restored';
  return { state, open: () => shared.openSearch(key, column), close: () => shared.openSearch(key, null) };
}

/**
 * Sets inspector filters from outside their panels (an Overview guide step), before the panel mounts: the panel starts
 * from the carried value, and split compare columns, which share one set, change together.
 */
export function useApplyFilters() {
  const store = use(CarriedFilters);
  const shared = use(SharedFilters);
  return (values: Partial<CarriedFilterValues>) => {
    const apply = <K extends keyof CarriedFilterValues>(key: K) => {
      const value = values[key];
      if (value === undefined) return;
      shared?.write(key, value);
      store?.write(key, value);
    };
    apply('network');
    apply('consoleLevel');
    apply('consoleText');
  };
}
