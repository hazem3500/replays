import { createContext, use, useState } from 'react';

import type { LevelFilter } from './console/model.ts';
import type { NetworkFilter } from './network/model.ts';

/** The inspector filters a suite keeps while the person moves between its runs. */
export interface CarriedFilterValues {
  network: NetworkFilter;
  consoleLevel: LevelFilter;
  consoleText: string;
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

/** Split compare columns: their panels read and write one set of filters instead of one each. */
export const SharedFilters = createContext<
  { values: { [K in keyof CarriedFilterValues]?: CarriedFilterValues[K] | undefined }; write: FilterCarry['write'] } | undefined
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
