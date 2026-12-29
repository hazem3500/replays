import type { CompareTile } from './tiles.ts';

/**
 * A recording's identity wherever it appears: its colour as a small rounded square, then its name. A name that does not
 * fit is cut with an ellipsis, or arrives already shortened as `shown`; the full name stays in the title and for screen readers.
 */
export function Identity({
  tile,
  shown,
  swatchOnly,
}: {
  tile: Pick<CompareTile, 'name' | 'colour'>;
  shown?: string | undefined;
  /** Only the colour: there is no room for enough of the name to mean anything. The name is the title and the spoken name. */
  swatchOnly?: boolean | undefined;
}) {
  if (swatchOnly)
    return (
      <span className="ct-identity" data-tile={tile.colour} data-swatch-only="" title={tile.name}>
        <span className="ct-swatch" aria-hidden="true" />
        <span className="sr-only">{tile.name}</span>
      </span>
    );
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
