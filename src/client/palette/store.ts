/** One row in the command palette. `time` shows right-aligned in mono; `keywords` are searched but not shown. */
export interface PaletteItem {
  id: string;
  label: string;
  detail?: string;
  time?: string;
  keywords?: string;
  run: () => void;
}

export interface PaletteSection {
  title: string;
  items: readonly PaletteItem[];
}

type Listener = () => void;

let open = false;
// why: builders run only while the palette is open, so a page re-rendering never rebuilds hundreds of rows.
const owners = new Map<string, () => readonly PaletteSection[]>();
const listeners = new Set<Listener>();
const emit = () => {
  for (const listener of listeners) listener();
};

export function subscribePalette(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const paletteOpen = () => open;
let sections: readonly PaletteSection[] = [];

/** The rows on offer, as the pages built them when the palette opened, in owner order. */
export const paletteSections = () => sections;

export function setPaletteOpen(next: boolean) {
  if (open === next) return;
  open = next;
  // invariant: built in the opening event, never during a render (page builders read live player state).
  sections = next ? [...owners.values()].flatMap((build) => build()) : [];
  emit();
}

/** Rebuilds the open palette's rows, for a section whose data arrived after the palette opened. */
export function refreshPalette() {
  if (!open) return;
  sections = [...owners.values()].flatMap((build) => build());
  emit();
}

/** A page offers its sections under `owner`; later owners (a run inside a suite) list after earlier ones. */
export function providePaletteSections(owner: string, build: (() => readonly PaletteSection[]) | undefined) {
  if (build) owners.set(owner, build);
  else owners.delete(owner);
}

/**
 * The sections whose rows contain every word of `query` (label, detail, time or keywords), each cut to `limit` rows.
 * An empty query lists the first rows of each section.
 */
export function filterPalette(all: readonly PaletteSection[], query: string, limit = 6): PaletteSection[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return all
    .map((section) => ({
      title: section.title,
      items: section.items
        .filter((item) => {
          const text = [item.label, item.detail, item.time, item.keywords].filter(Boolean).join(' ').toLowerCase();
          return words.every((word) => text.includes(word));
        })
        .slice(0, limit),
    }))
    .filter((section) => section.items.length > 0);
}
