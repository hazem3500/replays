import { useEffect, useRef, useState, type RefObject } from 'react';

import type { SheetStop } from '../lib/phone-sheet.ts';
import { attachListDrag, attachPointerDrag } from '../lib/sheet-gestures.ts';
import { createSheetMotion, type SheetMotion } from '../lib/sheet-motion.ts';

interface Fold {
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
}

function currentStop(collapsed: boolean, raised: boolean): SheetStop {
  if (collapsed) return 'folded';
  return raised ? 'raised' : 'default';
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
  const stop = currentStop(fold.collapsed, raised);
  const latest = useRef({ fold, stop });
  const motion = useRef<SheetMotion>(undefined);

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
    const sheet = createSheetMotion(shell, (target) => {
      setRaised(target === 'raised');
      const { fold: current } = latest.current;
      if ((target === 'folded') !== current.collapsed) current.onCollapsedChange(target === 'folded');
    });
    motion.current = sheet;
    const gesture = { sheet, enabled: () => getComputedStyle(element).display !== 'none', signal: controller.signal };
    attachPointerDrag(shell, gesture);
    attachListDrag(shell, gesture, () => latest.current.fold.collapsed);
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
