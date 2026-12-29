import type { CompareTile } from './tiles.ts';

/**
 * A recording's identity wherever it appears: its colour as a small rounded square, then its name. A name that does not
 * fit is cut with an ellipsis, or arrives already shortened as `shown`; the full name stays in the title and for screen readers.
 */
export function Identity({ tile, shown }: { tile: Pick<CompareTile, 'name' | 'colour'>; shown?: string | undefined }) {
  const cut = shown !== undefined && shown !== tile.name;
  return (
    <span className="ct-identity" data-tile={tile.colour}>
      <span className="ct-swatch" aria-hidden="true" />
      <span className="ct-name" title={tile.name}>
        {cut ? (
          <>
            <span aria-hidden="true">{shown}</span>
            <span className="sr-only">{tile.name}</span>
          </>
        ) : (
          tile.name
        )}
      </span>
    </span>
  );
}
