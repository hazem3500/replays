import type { OVERVIEW_TABS } from './overview-blocks.ts';
import type { StoryAggregation } from './story-series.ts';
import type { StoryInline } from './story-syntax.ts';

/** The story's parsed shape; story.ts parses into it and re-exports it. */
export const STORY_LIMITS = { bytes: 32 * 1024, nodes: 80, line: 400, sentence: 160, title: 120, label: 60, tracks: 4 } as const;

export type StoryResult = 'pass' | 'fail' | 'partial' | 'info';
export type StoryTab = (typeof OVERVIEW_TABS)[number];

/** Where a block jumps or what it opens: the moment, the tab and its filter (the guide's plumbing, guide-step.ts). */
export interface StoryTarget {
  at?: number;
  step?: number;
  tab?: StoryTab;
  filter?: string;
}

interface Base {
  /** Stable for writers: the author's `id=`, else derived from the directive and its time. */
  id: string;
  /** 1-based source lines the block spans, for patching it by id and for lint messages. */
  line: number;
  end: number;
}

export type StoryData =
  | (Base & { type: 'counter'; series: string; filter?: string; agg: StoryAggregation; label: string; good?: 'zero' | 'nonzero' })
  | (Base & { type: 'chart'; series: string; filter?: string; agg: StoryAggregation; bucket: number; label: string })
  | (Base & { type: 'track'; series: string[]; label?: string });

export type StoryLeaf =
  | (Base & { type: 'text'; inline: StoryInline[] })
  | (Base & { type: 'still'; at: number; caption?: string })
  | (Base & { type: 'action'; label: string; target: StoryTarget; do?: 'note' | 'play' | 'pause' })
  | StoryData;

export interface StoryCondition {
  from?: number;
  to?: number;
  /** Inclusive step index range: `step=14` or `step=14-16`. */
  steps?: [number, number];
  playing?: boolean;
  /** Only in this compare column (its side name or run id). */
  side?: string;
}

export type StoryNode =
  | StoryLeaf
  | (Base & { type: 'moment'; target: StoryTarget; until?: number; title: StoryInline[]; by?: string; children: StoryLeaf[] })
  | (Base & { type: 'when'; when: StoryCondition; children: StoryLeaf[] })
  | (Base & { type: 'note'; at: number; by: string; inline: StoryInline[] });

export interface StoryDoc {
  title?: string;
  /** `lyrics`: moments grow when current, shrink when past, dim ahead; `none`: a plain list. The author's choice. */
  follow: 'lyrics' | 'none';
  verdict?: { result: StoryResult; text: StoryInline[] };
  nodes: StoryNode[];
}

export interface StoryProblem {
  line: number;
  column: number;
  message: string;
  severity: 'error' | 'warning';
}
