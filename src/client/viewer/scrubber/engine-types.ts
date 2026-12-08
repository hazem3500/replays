import type { ReplayStep } from '../../../shared/replay.ts';
import type { Playback } from '../../player.ts';
import type { ScrubberMark, ScrubberSegment } from '../scrubber-marks.ts';
import type { ThumbSource } from './thumb.ts';

export interface ScrubberElements {
  root: HTMLElement;
  range: HTMLInputElement;
  bars: HTMLElement;
  knob: HTMLElement;
  anchor: HTMLElement;
  bubble: HTMLElement;
  time: HTMLElement;
  label: HTMLElement;
  thumb: HTMLElement;
  linked: HTMLElement;
}

export interface ScrubberEngineInput {
  elements: ScrubberElements;
  player: Playback;
  steps: readonly ReplayStep[];
  segments: readonly ScrubberSegment[];
  errorMarks: readonly ScrubberMark[];
  width: number;
  inset: number;
  /** The recording, for the hover preview; absent keeps the bubble to its label. */
  source?: ThumbSource | undefined;
  /** Annotation markers start a scrub through this; it is set while the engine runs. */
  annotation: { begin?: ((event: PointerEvent) => void) | undefined; ignoreClick: boolean };
}
