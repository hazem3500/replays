import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover.tsx';
import { Identity } from './Identity.tsx';
import type { CompareTile } from './tiles.ts';
// oxlint-disable-next-line import/no-unassigned-import -- why: visibility styles belong to the comparison's lazy chunk.
import './visibility.css';

export interface ReplayVisibilityState {
  tiles: readonly CompareTile[];
  hidden: readonly string[];
  onChange: (hidden: readonly string[]) => void;
}

export function ReplayVisibility({ tiles, hidden, onChange }: ReplayVisibilityState) {
  if (tiles.length < 2) return null;
  const shown = tiles.filter((tile) => !hidden.includes(tile.id));
  const baseline = shown.find((tile) => tile.baseline) ?? shown[0];
  const alternative = hidden.length > 0 && !shown.some((tile) => tile.baseline) && tiles.some((tile) => tile.baseline);
  return (
    <div className="ct-visibility" aria-label="Replay visibility">
      <Popover>
        <PopoverTrigger className="ct-visibility-trigger" title={alternative && baseline ? `Compared against ${baseline.name}` : undefined}>
          <AnimatedIcon name="sliders-horizontal" size={14} />
          {shown.length} of {tiles.length} shown
        </PopoverTrigger>
        <PopoverContent align="start" className="ct-visibility-picker">
          <PopoverTitle>Choose replays</PopoverTitle>
          {alternative && baseline ? <p className="ct-visibility-baseline">Compared against {baseline.name}</p> : null}
          {tiles.map((tile) => {
            const checked = !hidden.includes(tile.id);
            return (
              <div key={tile.id} className="ct-visibility-option">
                <label title={tile.name}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={checked && shown.length === 1}
                    onChange={() => onChange(checked ? [...hidden, tile.id] : hidden.filter((id) => id !== tile.id))}
                  />
                  <Identity tile={tile} />
                </label>
                <button
                  type="button"
                  className="ct-only"
                  onClick={() => onChange(tiles.filter((other) => other.id !== tile.id).map((other) => other.id))}
                  aria-label={`Show only ${tile.name}`}
                >
                  Only this one
                </button>
              </div>
            );
          })}
        </PopoverContent>
      </Popover>
      <div className="ct-hidden-replays">
        {tiles
          .filter((tile) => hidden.includes(tile.id))
          .map((tile) => (
            <button
              key={tile.id}
              type="button"
              className="ct-hidden-chip"
              data-replay-id={tile.id}
              aria-label={`Show ${tile.name}`}
              title={`Show ${tile.name}`}
              onClick={() => onChange(hidden.filter((id) => id !== tile.id))}
            >
              <Identity tile={tile} />
              <AnimatedIcon name="plus" size={12} />
            </button>
          ))}
      </div>
      {hidden.length > 1 ? (
        <button type="button" className="ct-only" onClick={() => onChange([])}>
          Show all
        </button>
      ) : null}
    </div>
  );
}
