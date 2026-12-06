import type { RefObject } from 'react';

import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { buttonVariants } from '@/components/ui/button.tsx';
import { Splitter } from '@/components/ui/splitter.tsx';
import { cn } from '@/lib/utils.ts';

import { defaultInspectorHeight, maxInspectorHeight, MIN_INSPECTOR_HEIGHT } from './inspector-size.ts';
import { MIN_STEPS_WIDTH, STEPS_WIDTH_KEY } from './StepRail.tsx';

const STRINGS = {
  inspector: 'Resize diagnostics panel',
  rail: 'Resize steps panel',
  steps: 'Steps',
};

/** The rail's resting width; the layout's --rail-width (viewer-layout.css) is the same number. */
const RAIL_WIDTH = 300;
const MAX_RAIL_WIDTH = 480;

/** The seam between the player and the diagnostics panel: drag, snap to the default, fold past the minimum. */
export function InspectorSplit({
  shell,
  height,
  onHeightChange,
  collapsed,
  onCollapsedChange,
  storageKey,
}: {
  shell: RefObject<HTMLElement | null>;
  /** Where the committed height is kept: the open view's own key. */
  storageKey: string;
  height: number;
  onHeightChange: (height: number) => void;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
}) {
  const fallback = defaultInspectorHeight();
  return (
    <Splitter
      orientation="horizontal"
      side="end"
      value={height}
      min={MIN_INSPECTOR_HEIGHT}
      max={maxInspectorHeight()}
      defaultValue={fallback}
      snapPoints={[fallback]}
      collapsible
      collapsed={collapsed}
      onChange={onHeightChange}
      onCollapsedChange={onCollapsedChange}
      onPreview={(size, folded) =>
        shell.current?.style.setProperty('--inspector-height', folded ? 'var(--inspector-folded-height)' : `${size}px`)
      }
      storageKey={storageKey}
      settleTarget={shell}
      label={STRINGS.inspector}
      className="inspector-split"
      testId="inspector-resizer"
    />
  );
}

/** The seam between the player and the steps rail; the toolbar's Steps button brings a folded rail back. */
export function RailSplit({
  workspace,
  width,
  onWidthChange,
  collapsed,
  onCollapsedChange,
}: {
  workspace: RefObject<HTMLElement | null>;
  width: number | undefined;
  onWidthChange: (width: number) => void;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
}) {
  return (
    <Splitter
      orientation="vertical"
      side="end"
      value={width ?? RAIL_WIDTH}
      min={MIN_STEPS_WIDTH}
      max={MAX_RAIL_WIDTH}
      defaultValue={RAIL_WIDTH}
      snapPoints={[RAIL_WIDTH]}
      collapsible
      collapsed={collapsed}
      onChange={onWidthChange}
      onCollapsedChange={onCollapsedChange}
      onPreview={(size) => {
        // why: the collapsed grid hides the rail; its width must remain available when only the fold flag changes.
        workspace.current?.style.setProperty('--steps-width', `${size}px`);
      }}
      storageKey={STEPS_WIDTH_KEY}
      settleTarget={workspace}
      label={STRINGS.rail}
      className="rail-split"
      testId="steps-resizer"
    />
  );
}

/** The toolbar's labelled Steps toggle: it opens and folds the rail, and says which it is. */
export function StepsButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={cn(
        buttonVariants({ variant: 'ghost', size: 'sm' }),
        'steps-toggle bg-transparent text-[var(--text-secondary)] aria-pressed:bg-muted aria-pressed:text-foreground',
      )}
      aria-pressed={open}
      aria-controls="steps-rail"
      onClick={onToggle}
      data-testid="steps-toggle"
    >
      <AnimatedIcon name="list" />
      {STRINGS.steps}
    </button>
  );
}
