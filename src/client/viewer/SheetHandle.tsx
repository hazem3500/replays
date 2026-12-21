import { useRef, type KeyboardEvent } from 'react';

import { usePhoneSheet } from '../hooks/use-phone-sheet.ts';
import { SHEET_ORDER, stepStop, type SheetStop } from '../lib/phone-sheet.ts';
import type { DockFold } from './InspectorDock.tsx';

const LABELS: Record<SheetStop, string> = { folded: 'Panel folded', default: 'Panel open', raised: 'Panel raised' };

/**
 * The phone panel's grip: a drag handle, and a slider for the keyboard and screen readers. The arrows step through
 * the sizes, Home and End jump to the ends, and Enter or Space (or a tap) toggles open and raised.
 */
export function SheetHandle({ fold }: { fold: DockFold }) {
  const grip = useRef<HTMLDivElement>(null);
  const { stop, goTo } = usePhoneSheet(grip, fold);

  const onKeyDown = (event: KeyboardEvent) => {
    const next = keyTarget(event.key, stop);
    if (!next) return;
    // why: the arrows size the panel here; they must not also seek the replay.
    event.preventDefault();
    event.stopPropagation();
    goTo(next === 'folded' && fold.canFold === false ? 'default' : next);
  };

  return (
    <div
      ref={grip}
      className="sheet-handle"
      role="separator"
      tabIndex={0}
      aria-orientation="horizontal"
      aria-label="Panel size"
      aria-valuemin={fold.canFold === false ? 1 : 0}
      aria-valuemax={SHEET_ORDER.length - 1}
      aria-valuenow={SHEET_ORDER.indexOf(stop)}
      aria-valuetext={LABELS[stop]}
      data-testid="sheet-handle"
      data-stop={stop}
      onKeyDown={onKeyDown}
      onClick={() => goTo(stop === 'default' ? 'raised' : 'default')}
    >
      <span className="sheet-grip" aria-hidden="true" />
    </div>
  );
}

function keyTarget(key: string, stop: SheetStop): SheetStop | undefined {
  if (key === 'ArrowUp') return stepStop(stop, 1);
  if (key === 'ArrowDown') return stepStop(stop, -1);
  if (key === 'Home') return 'folded';
  if (key === 'End') return 'raised';
  if (key === 'Enter' || key === ' ') return stop === 'default' ? 'raised' : 'default';
  return undefined;
}
