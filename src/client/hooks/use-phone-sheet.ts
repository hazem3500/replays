import { useEffect, useRef, useState, type RefObject } from 'react';

import { createSheetMotion } from '../lib/sheet-motion.ts';
import type { SheetStop } from '../lib/phone-sheet.ts';

/** Movement under this many px is a tap or a scroll that has not decided yet. */
const SLOP = 6;
const PANEL = '.inspector-panel';
const swallow = (click: Event) => click.stopPropagation();
const ZONES = '.sheet-handle, .inspector-tabs';

interface Fold {
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
}

function scrollParent(from: Element | null, limit: Element): HTMLElement | undefined {
  for (let node = from; node && node !== limit.parentElement; node = node.parentElement) {
    if (node instanceof HTMLElement && node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY))
      return node;
  }
  return undefined;
}

/**
 * The phone panel as a snap sheet: its handle and tab row drag it, and a downward drag on the list while the list is
 * at its top drags it too (otherwise the list scrolls). A drag follows the finger 1:1 and settles on a stop with the
 * release velocity; `goTo` settles from rest (keyboard). Folded is the existing fold, so the saved panel state and the
 * fold control keep working. Raised is the `data-sheet` attribute on the shell, which the stylesheet turns into a
 * smaller player.
 */
export function usePhoneSheet(handle: RefObject<HTMLElement | null>, fold: Fold) {
  const [raised, setRaised] = useState(false);
  if (fold.collapsed && raised) setRaised(false);
  const stop: SheetStop = fold.collapsed ? 'folded' : raised ? 'raised' : 'default';
  const latest = useRef({ fold, stop });
  const motion = useRef<ReturnType<typeof createSheetMotion>>(undefined);

  useEffect(() => {
    latest.current = { fold, stop };
  });

  useEffect(() => {
    const shell = handle.current?.closest<HTMLElement>('.app-shell');
    if (shell) shell.toggleAttribute('data-sheet', stop === 'raised');
    return () => shell?.removeAttribute('data-sheet');
  }, [handle, stop]);

  useEffect(() => {
    const element = handle.current;
    const shell = element?.closest<HTMLElement>('.app-shell');
    if (!element || !shell) return;
    const controller = new AbortController();
    const { signal } = controller;
    const sheet = createSheetMotion(shell, (target) => {
      setRaised(target === 'raised');
      const { fold: current } = latest.current;
      if ((target === 'folded') !== current.collapsed) current.onCollapsedChange(target === 'folded');
    });
    motion.current = sheet;
    const enabled = () => getComputedStyle(element).display !== 'none';

    let pointer: { id: number; x: number; y: number; zone: Element; live: boolean } | undefined;
    shell.addEventListener(
      'pointerdown',
      (event) => {
        const zone = event.target instanceof Element ? event.target.closest(ZONES) : null;
        if (!zone || !enabled() || (event.pointerType === 'mouse' && event.button !== 0)) return;
        pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, zone, live: false };
        // invariant: a finger landing on a settling sheet catches it where it is.
        if (sheet.active && sheet.grab(event.clientY)) pointer.live = true;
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

    // why: the list scrolls natively, so its gesture is read from touch events, where a drag that belongs to the
    // sheet can still be claimed before the scroll begins.
    let touch: { x: number; y: number; mode: 'undecided' | 'sheet' | 'scroll'; scroller: HTMLElement | undefined } | undefined;
    shell.addEventListener(
      'touchstart',
      (event) => {
        const point = event.touches[0];
        const panel = event.target instanceof Element ? event.target.closest(PANEL) : null;
        if (!point || event.touches.length !== 1 || !panel || !enabled()) return;
        touch = { x: point.clientX, y: point.clientY, mode: 'undecided', scroller: scrollParent(event.target as Element, panel) };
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
          const claims = dy > 0 && Math.abs(dy) > Math.abs(point.clientX - touch.x) && atTop && !latest.current.fold.collapsed;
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
    return () => {
      controller.abort();
      sheet.destroy();
      motion.current = undefined;
    };
  }, [handle]);

  return {
    stop,
    goTo: (target: SheetStop) => {
      if (target !== stop) motion.current?.settleTo(target);
    },
  };
}
