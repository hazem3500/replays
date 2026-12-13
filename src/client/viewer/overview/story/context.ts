import { createContext, use } from 'react';

import type { StoryTarget } from '../../../../shared/story.ts';
import type { ReplayStep } from '../../../../shared/replay.ts';
import type { ThumbSource } from '../../scrubber/thumb.ts';
import type { StorySeriesData } from './series.ts';

/** What a story's blocks read and the actions an author may wire to them; nothing here runs author code. */
export interface StoryScope {
  data: StorySeriesData;
  steps: readonly ReplayStep[];
  duration: number;
  /** This column's run id, matched by `side=`; `focused` and `compared` also match by role. */
  runId: string;
  focused: boolean;
  source?: ThumbSource | undefined;
  /** Seek, then open the tab with its filter set (guide-step.ts plumbing). */
  go: (target: StoryTarget) => void;
  /** Opens the note box at the playhead; absent when editing is off. */
  note?: (() => void) | undefined;
}

export const StoryContext = createContext<StoryScope | null>(null);

export function useStory() {
  const scope = use(StoryContext);
  if (!scope) throw new Error('useStory needs a StoryContext provider');
  return scope;
}

/** The index of the last shown step at or before `time`, or -1 before the first. */
export function stepAt(steps: readonly ReplayStep[], time: number) {
  let current = -1;
  for (const [index, step] of steps.entries()) {
    if (step.folded || step.kind === 'stop') continue;
    if (step.at > time) break;
    current = index;
  }
  return current;
}

/** When a target is: its own time, else its step's time. */
export const targetTime = (target: StoryTarget, steps: readonly ReplayStep[]) =>
  target.at ?? (target.step === undefined ? undefined : steps[target.step]?.at);
