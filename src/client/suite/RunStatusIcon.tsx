import { AnimatedIcon, type AnimatedIconName } from '@/components/animated-icon.tsx';

const ICONS: Record<string, AnimatedIconName> = {
  failed: 'circle-x',
  partial: 'circle-alert',
  running: 'loader-circle',
  passed: 'circle-check',
  complete: 'circle-check',
};

/**
 * A run's result as a coloured glyph at the head of its row: a cross for failed, a tick for passed, a dashed ring
 * for a run with nothing to play. Shape carries the result as well as colour, so it reads without colour too.
 */
export function RunStatusIcon({ tone }: { tone: string }) {
  return <AnimatedIcon name={ICONS[tone] ?? 'circle-dashed'} className="run-status-icon" data-tone={tone} size={14} aria-hidden="true" />;
}
