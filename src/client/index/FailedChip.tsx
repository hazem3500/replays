import { AnimatedIcon } from '@/components/animated-icon.tsx';

/**
 * The one-tap "Failed" preset beside Filter: the same switch as the menu's "Has errors" row, so the menu, the URL
 * (`errors=1`) and the chip always agree. The desktop token for that switch is left out because the pressed chip
 * already says it.
 */
export function FailedChip({ pressed, onChange }: { pressed: boolean; onChange: (pressed: boolean) => void }) {
  return (
    <button
      type="button"
      className="scope-button scope-chip"
      aria-pressed={pressed}
      title="Show only replays with errors"
      data-testid="failed-chip"
      onClick={() => onChange(!pressed)}
    >
      <AnimatedIcon name="circle-alert" trigger="state" play={pressed} hover />
      Failed
    </button>
  );
}
