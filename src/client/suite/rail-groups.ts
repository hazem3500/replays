import { monograms, shortNames } from '../compare/tiles.ts';
import type { ReviewSuiteIndexRun } from '../../shared/review-suite.ts';
import { runSections } from './runs.ts';

/** One group on the slim rail: its name, its mark, its runs and each run's mark within the group. */
export interface RailGroup<T> {
  name: string;
  mark: string;
  runs: T[];
  marks: string[];
}

/**
 * The slim rail's groups, from runs already in sidebar order: one per plan `group`, then "Other runs" for the
 * ungrouped, the same sections the phone run picker lists. Runs are marked within their own group, so a group of six
 * reads 1 to 6 under its own chip instead of one long count down the rail. Empty for a suite without groups.
 */
export function railGroups<T extends Pick<ReviewSuiteIndexRun, 'group' | 'label'>>(runs: readonly T[]): RailGroup<T>[] {
  const sections = runSections(runs).flatMap((section) => (section.name === undefined ? [] : [{ name: section.name, runs: section.runs }]));
  // why: names are shortened across the whole suite, so a prefix every run shares ("#9926: ") never becomes a mark.
  const short = shortNames(runs.map((run) => run.label));
  const names = new Map(runs.map((run, index) => [run, short[index] ?? run.label]));
  const groupMarks = monograms(sections.map((section) => section.name));
  return sections.map((section, index) => ({
    ...section,
    mark: groupMarks[index] ?? String(index + 1),
    marks: monograms(section.runs.map((run) => names.get(run) ?? run.label)),
  }));
}

const TONE_RANK = ['failed', 'running', 'partial', 'waiting'];

/** A group's one status dot: its most urgent run's tone (failed, then running, partial, waiting), else the first. */
export function groupTone(tones: readonly string[]) {
  return TONE_RANK.find((tone) => tones.includes(tone)) ?? tones[0] ?? 'waiting';
}
