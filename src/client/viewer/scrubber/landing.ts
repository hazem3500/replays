import { runLabel } from '../scrubber-marks.ts';
import type { EngineContext } from './engine-context.ts';

const markerOf = (event: Event) =>
  event.target instanceof Element ? event.target.closest<HTMLElement>('.scrubber-highlight-marker') : null;

/** Keyboard landings: a seek by key onto a step, or focus on a highlight marker, names it in the bubble at once. */
export function createLanding(ctx: EngineContext) {
  const { elements, player, steps, state, update, bubble, fill, hide, inset } = ctx;
  const { root: element, range, bubble: bubbleEl } = elements;
  return {
    onKey: () => update({ keyed: true }),
    onKeyUp: () => update({ keyed: false }),
    onSeek: () => {
      if (state.scrubbing || state.hovering || !state.keyed || document.activeElement !== range) return;
      update({ keyed: false });
      const time = player.getTime();
      const step = steps.find((candidate) => Math.abs(candidate.at - time) < 1);
      if (!step) {
        if (state.landed) hide();
        return;
      }
      bubbleEl.dataset.instant = '';
      bubble.write(time, runLabel([step.label]), 'step');
      bubble.show(fill.knobX(time), true);
      update({ landed: true });
    },
    onBlur: () => {
      update({ keyed: false });
      if (state.landed) hide();
    },
    onMarkerFocus: (event: FocusEvent) => {
      const marker = markerOf(event);
      if (!marker || state.scrubbing || !marker.matches(':focus-visible')) return;
      const box = marker.getBoundingClientRect();
      bubbleEl.dataset.instant = '';
      bubble.write(Number(marker.dataset.at), marker.dataset.label ?? '', 'highlight');
      bubble.show(box.left + box.width / 2 - element.getBoundingClientRect().left - inset, true);
      update({ landed: true });
    },
    onMarkerBlur: (event: FocusEvent) => {
      if (markerOf(event) && state.landed && !state.hovering) hide();
    },
  };
}
