import { type RefObject, useLayoutEffect, useRef } from 'react';

import type { ScrubberEngineInput } from '../viewer/scrubber/engine-types.ts';
import { startScrubberEngine } from '../viewer/scrubber/engine.ts';

/**
 * Runs the scrubber's interaction engine against its rendered elements, rebuilt only when its inputs change. Returns
 * the refs the scrubber puts on those elements, and the annotation hand-off its markers use.
 */
export function useScrubberEngine(
  root: RefObject<HTMLDivElement | null>,
  range: RefObject<HTMLInputElement | null>,
  input: Omit<ScrubberEngineInput, 'elements' | 'annotation'>,
) {
  const { player, steps, segments, errorMarks, width, inset, source } = input;
  const bars = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLSpanElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const thumb = useRef<HTMLDivElement>(null);
  const linked = useRef<HTMLSpanElement>(null);
  const annotation = useRef<ScrubberEngineInput['annotation']>({ ignoreClick: false });
  useLayoutEffect(() => {
    const [rootEl, rangeEl, barsEl, knobEl, anchorEl, bubbleEl, timeEl, labelEl, thumbEl, linkedEl] = [
      root.current,
      range.current,
      bars.current,
      knob.current,
      anchor.current,
      bubble.current,
      time.current,
      label.current,
      thumb.current,
      linked.current,
    ];
    if (!rootEl || !rangeEl || !barsEl || !knobEl || !anchorEl || !bubbleEl || !timeEl || !labelEl || !thumbEl || !linkedEl) return;
    return startScrubberEngine({
      elements: {
        root: rootEl,
        range: rangeEl,
        bars: barsEl,
        knob: knobEl,
        anchor: anchorEl,
        bubble: bubbleEl,
        time: timeEl,
        label: labelEl,
        thumb: thumbEl,
        linked: linkedEl,
      },
      player,
      steps,
      segments,
      errorMarks,
      width,
      inset,
      source,
      annotation: annotation.current,
    });
  }, [root, range, player, steps, segments, errorMarks, width, inset, source]);
  // why: a highlight marker starts a possible drag on the bar.
  const beginAnnotation = (event: PointerEvent) => annotation.current.begin?.(event);
  // invariant: true once when the click that ends a marker drag should not select the marker.
  const consumeDragClick = () => {
    const ignore = annotation.current.ignoreClick;
    annotation.current.ignoreClick = false;
    return ignore;
  };
  return { bars, knob, anchor, bubble, time, label, thumb, linked, beginAnnotation, consumeDragClick };
}
