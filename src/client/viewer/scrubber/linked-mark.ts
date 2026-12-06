import { getLinkedFocus, subscribeLinkedFocus } from '../linked-focus.ts';

/**
 * Marks the moment of a request, console line or beat hovered elsewhere with a stem on the bars. The scrubber's own
 * hover is not echoed back. Returns the unsubscribe.
 */
export function startLinkedMark(element: HTMLElement, toX: (time: number) => number) {
  const stem = element;
  const show = () => {
    const focus = getLinkedFocus();
    if (!focus || focus.source === 'scrubber') {
      stem.dataset.visible = 'false';
      return;
    }
    stem.style.transform = `translate3d(${toX(focus.at)}px, 0, 0)`;
    stem.dataset.visible = 'true';
  };
  show();
  return subscribeLinkedFocus(show);
}
