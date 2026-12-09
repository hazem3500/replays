import type { OverviewGuideStep } from '../../../shared/overview.ts';
import { formatClock } from '../../../shared/replay.ts';
import type { CarriedFilterValues } from '../carried-filters.ts';
import type { LevelFilter } from '../console/model.ts';
import { NO_FILTER, type StatusFilter } from '../network/model.ts';

const NETWORK_STATUS: ReadonlyMap<string, StatusFilter> = new Map([
  ['failed', 'failed'],
  ['slow', 'slow'],
  ['focus', 'focus'],
]);
const CONSOLE_LEVELS: Readonly<Record<string, LevelFilter>> = {
  error: 'error',
  warn: 'warn',
  warning: 'warn',
  info: 'info',
  log: 'info',
  debug: 'debug',
};
const TAB_NAMES: Readonly<Record<string, string>> = {
  network: 'Network',
  console: 'Console',
  performance: 'Performance',
  context: 'Context',
};

/** The filters a guide step sets: on Network a status word or search text, on Console a level or search text. */
export function guideFilters(step: OverviewGuideStep): Partial<CarriedFilterValues> {
  const filter = step.filter?.trim();
  if (!filter) return {};
  const word = filter.toLowerCase();
  if (step.tab === 'network') {
    const status = NETWORK_STATUS.get(word);
    return { network: status ? { ...NO_FILTER, status } : { ...NO_FILTER, text: filter } };
  }
  if (step.tab !== 'console') return {};
  const level = CONSOLE_LEVELS[word];
  return level ? { consoleLevel: level, consoleText: '' } : { consoleLevel: 'all', consoleText: filter };
}

/** Where a step goes, short enough for one line: "Network · clients · 0:04.8". */
export function guideWhere(step: OverviewGuideStep, at?: number) {
  return [step.tab ? TAB_NAMES[step.tab] : undefined, step.filter, at === undefined ? undefined : formatClock(at)]
    .filter(Boolean)
    .join(' · ');
}
