import type { SheetMotion } from './sheet-motion.ts';

/** Movement under this many px is a tap or a scroll that has not decided yet. */
const SLOP = 6;
const PANEL = '.inspector-panel';
const ZONES = '.sheet-handle, .inspector-tabs';
const swallow = (click: Event) => click.stopPropagation();

interface Gesture {
  sheet: SheetMotion;
  /** Whether the sheet takes gestures at all: false when the handle is hidden (landscape phones). */
  enabled: () => boolean;
  signal: AbortSignal;
}

function scrollParent(from: Element | null, limit: Element): HTMLElement | undefined {
  for (let node = from; node && node !== limit.parentElement; node = node.parentElement) {
    if (node instanceof HTMLElement && node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY))
      return node;
  }
  return undefined;
}

/** The handle and the tab row drag the sheet by pointer; a drag ends without also picking the tab under the finger. */
export function attachPointerDrag(shell: HTMLElement, { sheet, enabled, signal }: Gesture) {
  let pointer: { id: number; x: number; y: number; zone: Element; live: boolean } | undefined;
  shell.addEventListener(
    'pointerdown',
    (event) => {
      const zone = event.target instanceof Element ? event.target.closest(ZONES) : null;
      if (!zone || !enabled() || (event.pointerType === 'mouse' && event.button !== 0)) return;
      // invariant: a finger landing on a settling sheet catches it where it is.
      const caught = sheet.active && sheet.grab(event.clientY);
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, zone, live: caught };
    },
    { signal },
  );
  shell.addEventListener(
    'pointermove',
    (event) => {
      if (!pointer || event.pointerId !== pointer.id) return;
      if (!pointer.live) {
        const dy = event.clientY - pointer.y;
        if (Math.abs(dy) < SLOP || Math.abs(dy) < Math.abs(event.clientX - pointer.x) || !sheet.grab(event.clientY)) return;
        pointer.live = true;
        pointer.zone.setPointerCapture(event.pointerId);
      }
      sheet.move(event.clientY);
    },
    { signal },
  );
  const end = (event: PointerEvent) => {
    if (!pointer || event.pointerId !== pointer.id) return;
    const { live, zone } = pointer;
    pointer = undefined;
    if (!live) return;
    sheet.release();
    // why: the tap a drag ends with must not also pick the tab under the finger.
    zone.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => zone.removeEventListener('click', swallow, { capture: true }), 0);
  };
  shell.addEventListener('pointerup', end, { signal });
  shell.addEventListener('pointercancel', end, { signal });
}

/**
 * A downward drag on the panel's list while the list is at its top drags the sheet; otherwise the list scrolls.
 * why: the list scrolls natively, so its gesture is read from touch events, where a drag that belongs to the sheet can
 * still be claimed before the scroll begins.
 */
export function attachListDrag(shell: HTMLElement, { sheet, enabled, signal }: Gesture, folded: () => boolean) {
  let touch: { x: number; y: number; mode: 'undecided' | 'sheet' | 'scroll'; scroller: HTMLElement | undefined } | undefined;
  shell.addEventListener(
    'touchstart',
    (event) => {
      const point = event.touches[0];
      const target = event.target instanceof Element ? event.target : null;
      const panel = target?.closest(PANEL);
      if (!point || !target || !panel || event.touches.length !== 1 || !enabled()) return;
      touch = { x: point.clientX, y: point.clientY, mode: 'undecided', scroller: scrollParent(target, panel) };
      if (sheet.active && sheet.grab(point.clientY)) touch.mode = 'sheet';
    },
    { signal, passive: true },
  );
  shell.addEventListener(
    'touchmove',
    (event) => {
      const point = event.touches[0];
      if (!touch || !point) return;
      if (touch.mode === 'undecided') {
        const dy = point.clientY - touch.y;
        if (Math.abs(dy) < SLOP && Math.abs(point.clientX - touch.x) < SLOP) return;
        const atTop = !touch.scroller || touch.scroller.scrollTop <= 0;
        const claims = dy > 0 && Math.abs(dy) > Math.abs(point.clientX - touch.x) && atTop && !folded();
        touch.mode = claims && sheet.grab(point.clientY) ? 'sheet' : 'scroll';
      }
      if (touch.mode !== 'sheet') return;
      if (event.cancelable) event.preventDefault();
      sheet.move(point.clientY);
    },
    { signal, passive: false },
  );
  const touchEnd = () => {
    if (touch?.mode === 'sheet') sheet.release();
    touch = undefined;
  };
  shell.addEventListener('touchend', touchEnd, { signal });
  shell.addEventListener('touchcancel', touchEnd, { signal });
}
