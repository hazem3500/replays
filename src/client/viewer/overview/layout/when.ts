import { createContext, use } from 'react';

import type { LayoutCard, OverviewAnchor, OverviewSide, OverviewWhen } from '../../../../shared/overview.ts';
import type { ReplayStep } from '../../../../shared/replay.ts';
import type { ThumbSource } from '../../scrubber/thumb.ts';
import { usePlayerState, usePlayhead } from '../../../player.ts';
import { activeStepIndex } from '../../../timeline.ts';
import type { FirstFailure, SlotName, SlotSource } from './defaults.ts';
import type { LayoutData } from './series.ts';

/** What the playback inputs read for one column: its own clock, step, play state and side. */
export interface PlaybackInputs {
  time: number;
  playing: boolean;
  steps: readonly ReplayStep[];
  duration: number;
  side: OverviewSide;
}

/**
 * invariant: `when` only lights or dims a block; it never adds or removes one, so playing a recording never moves the
 * page under the reader. Every field that is set must hold.
 */
export function holds(when: OverviewWhen | undefined, input: PlaybackInputs) {
  if (!when) return true;
  if (when.side !== undefined && when.side !== input.side) return false;
  if (when.playing !== undefined && when.playing !== input.playing) return false;
  if (when.from !== undefined && input.time < when.from) return false;
  if (when.until !== undefined && input.time >= when.until) return false;
  if (when.step !== undefined && activeStepIndex(input.steps, input.time, input.duration) !== when.step) return false;
  return true;
}

export interface LayoutContextValue {
  data: LayoutData;
  duration: number;
  side: OverviewSide;
  source: ThumbSource | undefined;
  sources: Record<SlotName, SlotSource>;
  pinned: ReadonlySet<string>;
  editable: boolean;
  seek: (anchor: OverviewAnchor) => void;
  open: (card: LayoutCard) => void;
  /** Seeks to the first failure and opens its Console or Network row. */
  openFailure: (failure: FirstFailure) => void;
  edit: (block: string, set: Record<string, unknown>) => Promise<string | undefined>;
  note: (text: string) => Promise<string | undefined>;
}

export const LayoutContext = createContext<LayoutContextValue | null>(null);

export function useLayout() {
  const value = use(LayoutContext);
  if (!value) throw new Error('useLayout needs a LayoutOverview');
  return value;
}

/** Whether a block's `when` holds right now in this column; re-renders only when the answer flips. */
export function useHolds(when: OverviewWhen | undefined) {
  const { data, duration, side } = useLayout();
  const playing = usePlayerState().status === 'playing';
  return usePlayhead((time) => holds(when, { time, playing, steps: data.steps, duration, side }));
}
