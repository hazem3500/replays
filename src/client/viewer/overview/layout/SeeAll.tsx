/** How many rows a list under the verdict card shows before "See all". */
export const PREVIEW_ROWS = 3;

const STRINGS = {
  all: (total: number) => `See all ${total}`,
  fewer: 'Show fewer',
};

/** The toggle under a list that is longer than its preview. Renders nothing when the preview already shows every row. */
export function SeeAll({ total, open, controls, onToggle }: { total: number; open: boolean; controls: string; onToggle: () => void }) {
  if (total <= PREVIEW_ROWS) return null;
  return (
    <button type="button" className="lo-link lo-more" aria-expanded={open} aria-controls={controls} onClick={onToggle}>
      {open ? STRINGS.fewer : STRINGS.all(total)}
    </button>
  );
}
