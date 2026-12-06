import { useEffect, useEffectEvent, useSyncExternalStore } from 'react';

import { useMediaQuery } from '../media.ts';
import { type PaletteSection, paletteOpen, providePaletteSections, setPaletteOpen, subscribePalette } from '../palette/store.ts';

/** invariant: phones get no palette (vision: the scrubber and story card are their navigation). */
export const PALETTE_MEDIA = '(min-width: 640px)';

/** Whether the palette is open, and ⌘K / Ctrl K opening it from anywhere on a wide screen. */
export function useCommandPalette() {
  const open = useSyncExternalStore(subscribePalette, paletteOpen, () => false);
  const wide = useMediaQuery(PALETTE_MEDIA);
  useEffect(() => {
    if (!wide) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.key !== 'k' && event.key !== 'K') || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      event.preventDefault();
      setPaletteOpen(!paletteOpen());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [wide]);
  return open && wide;
}

/** Offers this page's rows to the palette while it is mounted; `build` runs only when the palette opens. */
export function usePaletteSections(owner: string, build: () => readonly PaletteSection[]) {
  const latest = useEffectEvent(build);
  useEffect(() => {
    providePaletteSections(owner, () => latest());
    return () => providePaletteSections(owner, undefined);
  }, [owner]);
}
