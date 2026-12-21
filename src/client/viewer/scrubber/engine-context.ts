import { createBubble } from './bubble.ts';
import type { ScrubberEngineInput } from './engine-types.ts';
import { createFill } from './fill.ts';
import { createHoverThumb } from './thumb.ts';

/** What the pointer and keyboard are doing to the strip right now; the engine's parts read it and change it only through `update`. */
export interface ScrubState {
  scrubbing: boolean;
  hovering: boolean;
  lastPointerX: number;
  /** The bubble is showing because the keyboard landed on a step or marker, not because of the pointer. */
  landed: boolean;
  keyed: boolean;
}

/** The scrubber's shared geometry, bubble, fill and preview, built once per engine run and handed to its parts. */
export function createEngineContext(input: ScrubberEngineInput) {
  const { elements, player, width, inset, source } = input;
  const { root: element, bubble: bubbleEl } = elements;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const duration = player.duration;
  const toX = (time: number) => (duration > 0 ? Math.min(1, Math.max(0, time / duration)) : 0) * width;
  const toTime = (x: number) => (width > 0 ? Math.round((x / width) * duration) : 0);
  const pointerX = (clientX: number) => Math.min(width, Math.max(0, clientX - element.getBoundingClientRect().left - inset));
  const mutable: ScrubState = { scrubbing: false, hovering: false, lastPointerX: 0, landed: false, keyed: false };
  const state: Readonly<ScrubState> = mutable;
  const update = (patch: Partial<ScrubState>) => {
    Object.assign(mutable, patch);
  };
  const bubble = createBubble(elements, inset, width + inset * 2, reducedMotion);
  const fill = createFill({
    element,
    bars: elements.bars,
    knob: elements.knob,
    player,
    segments: input.segments,
    width,
    reducedMotion,
    dragging: () => state.scrubbing,
  });
  const thumb = source && !window.matchMedia('(pointer: coarse)').matches ? createHoverThumb(elements.thumb, source) : undefined;
  const noPreview = () => {
    if (!('thumb' in bubbleEl.dataset)) return;
    delete bubbleEl.dataset.thumb;
    bubble.remeasure();
  };
  return {
    ...input,
    state,
    update,
    toX,
    toTime,
    pointerX,
    bubble,
    fill,
    thumb,
    noPreview,
    hide: () => {
      update({ landed: false });
      bubble.hide();
    },
    // why: the first time the hover preview draws, the bubble grows to hold it.
    preview: (time: number) => {
      if (!thumb?.request(time)) {
        noPreview();
        return;
      }
      if (!('thumb' in bubbleEl.dataset)) {
        bubbleEl.dataset.thumb = '';
        bubble.remeasure();
      }
    },
  };
}

export type EngineContext = ReturnType<typeof createEngineContext>;
