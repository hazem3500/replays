import { type CSSProperties, createContext, type ReactNode, use } from 'react';

import { AnimatedIcon, type AnimatedIconName } from '@/components/animated-icon.tsx';
import { PlaySpinner } from '@/components/play-spinner.tsx';
import { cssVars } from './lib/css-vars.ts';
import { buttonVariants } from '@/components/ui/button.tsx';
import { cn } from '@/lib/utils.ts';

import { commentsEnabled } from './comments/enabled.ts';
import { useLoadingProgressMotion } from './hooks/use-loading-progress-motion.ts';
import { useLoadProgress } from './load-progress.ts';
import { editingEnabled } from './config.ts';
import { Topbar, type TopbarMenuItem } from './Topbar.tsx';
import { formatClock, type ReplayTimelineSummary } from '../shared/replay.ts';
import { barBox, MAX_SEGMENTS, notchX, SEGMENT_GAP, scrubberSegments } from './viewer/scrubber-marks.ts';
import { ScrubberKeyHints } from './viewer/scrubber/Evidence.tsx';
import './viewer/scrubber/story.css';
import './viewer/break-flag.css';

/**
 * The labels the viewer's own parts show while its code and the replay load. They repeat the viewer chunk's (Viewer.tsx,
 * StepRail.tsx, viewer/inspector-tabs.ts) because this file renders before that chunk is there; keep them in sync.
 */
const STRINGS = {
  untitled: 'Opening replay',
  shortcuts: 'Keyboard shortcuts',
  steps: 'Steps',
  stepCount: (count: number) => `1 of ${count}`,
  time: '0:00.0',
  tabs: ['Console', 'Network', 'Performance', 'Context'],
  comments: 'Comments',
  broke: 'Broke here',
};

/** Desktop's bar icons, in the viewer's order (Edit only where editing is on); phones keep Edit and More. Details and
 * the theme live in More (DesktopHeader.tsx), so the bar keeps exactly the places the viewer fills. */
const DESKTOP_ICONS: readonly AnimatedIconName[] = ['link', 'download'];
const ICON_BUTTON = cn(
  buttonVariants({ variant: 'ghost', size: 'icon' }),
  'text-[var(--text-tertiary)] [&_svg:not([class*=size-])]:size-4',
);
/** Desktop's More menu holds the viewer's one fixed item; it waits, disabled, until the viewer is there. */
const WAITING_ITEMS: TopbarMenuItem[] = [
  { label: STRINGS.shortcuts, icon: <AnimatedIcon name="keyboard" />, onSelect: () => {}, disabled: true },
];
/** Stand-in rows in the rail; a long replay's list runs past the fold anyway. */
const MAX_RAIL_ROWS = 8;
const RAIL_WIDTHS = [64, 52, 72, 44, 58, 68, 48, 60];
/** Stable keys for stand-ins that only differ by position. */
const SLOTS = Array.from({ length: MAX_SEGMENTS }, (_, slot) => `slot-${slot}`);

/**
 * A suite's loading run keeps its play button live: a press is remembered and the run starts the moment it is ready
 * (suite/play-intent.ts), so `wanted` turns the button into a spinner until then.
 */
export interface LoadingPlay {
  wanted: boolean;
  toggle(): void;
}
export const LoadingPlayContext = createContext<LoadingPlay | undefined>(undefined);

/** A control the viewer will enable: the real button, disabled and out of the tab order until it is there. */
function InertButton({ className, children }: { className: string; children: ReactNode }) {
  return (
    <button type="button" className={className} disabled tabIndex={-1} data-loading-action="">
      {children}
    </button>
  );
}

function InertIcon({ name }: { name: AnimatedIconName }) {
  return (
    <InertButton className={ICON_BUTTON}>
      <AnimatedIcon name={name} />
    </InertButton>
  );
}

function LoadingActions({ mobile, compare }: { mobile: boolean; compare: boolean }) {
  const edit = editingEnabled() ? <InertIcon name="pencil" /> : null;
  if (mobile)
    return (
      <span className="sk-actions" aria-hidden="true">
        {edit}
      </span>
    );
  return (
    <span className="sk-actions" aria-hidden="true">
      {compare ? (
        <>
          <span className="sk-layout-switch" />
          <InertButton className={ICON_BUTTON}>{null}</InertButton>
        </>
      ) : null}
      {edit}
      {DESKTOP_ICONS.map((name) => (
        <InertIcon key={name} name={name} />
      ))}
    </span>
  );
}

/**
 * The top bar while loading: the back link works, the title is the one the opening page knew (a quiet bar when the
 * replay was opened directly), and the viewer's icons wait inert in their places. `progress` hangs along its bottom edge.
 * A comparison's bar (a suite's) keeps the places of its layout switch and Add a recording instead of Compare.
 */
export function LoadingTopbar({
  title,
  mobile,
  compare = false,
  progress,
}: {
  title: string | undefined;
  mobile: boolean;
  compare?: boolean;
  progress: ReactNode;
}) {
  return (
    <div className="sk-topbar" data-untitled={title ? undefined : ''}>
      <Topbar
        title={title ?? STRINGS.untitled}
        compact={mobile}
        actions={<LoadingActions mobile={mobile} compare={compare} />}
        alwaysMenu
        appearanceInMenu
        menuItems={mobile ? [] : WAITING_ITEMS}
      />
      {progress}
    </div>
  );
}

/** The transport's row: play, the clock at zero and the seek bar's track, cut into the replay's steps when known. */
export type LoadingTimeline = ReplayTimelineSummary & { duration: number };

/** why: the track's width is unknown before layout; bars are laid out at a typical width and drawn in percent. */
const NOMINAL_TRACK = 960;

/** The loaded scrubber's bars and first error mark for a listed timeline, in percent of the track. */
export function loadingTrack(timeline: LoadingTimeline) {
  const { duration } = timeline;
  if (!(duration > 0)) return undefined;
  const steps = timeline.steps.map((at) => ({ at, label: '' }));
  const segments = scrubberSegments(steps, duration, NOMINAL_TRACK);
  const boxes = segments.map((segment, index) => barBox(segment, index, segments.length, duration, NOMINAL_TRACK));
  const pct = (px: number) => (px / NOMINAL_TRACK) * 100;
  const first = timeline.errors[0];
  return {
    bars: boxes.map((box) => ({ left: pct(box.left), width: pct(box.width) })),
    errors: timeline.errors.map((error) => pct(notchX((Math.min(duration, Math.max(0, error.at)) / duration) * NOMINAL_TRACK, boxes))),
    broke: first
      ? { at: first.at, x: pct(notchX((Math.min(duration, Math.max(0, first.at)) / duration) * NOMINAL_TRACK, boxes)) }
      : undefined,
  };
}

export function LoadingTransport({ steps, timeline }: { steps: number | undefined; timeline?: LoadingTimeline | undefined }) {
  const segments = Math.max(1, Math.min(steps ?? 1, MAX_SEGMENTS));
  const play = use(LoadingPlayContext);
  const track = timeline ? loadingTrack(timeline) : undefined;
  return (
    <div className="transport sk-transport" aria-hidden="true">
      {play ? (
        // why: the transport is hidden from assistive tech while loading, so Space and K carry the keyboard path.
        <button
          type="button"
          className={cn(ICON_BUTTON, 'play-button')}
          tabIndex={-1}
          aria-label={play.wanted ? 'Cancel play' : 'Play'}
          aria-busy={play.wanted || undefined}
          onClick={play.toggle}
        >
          {play.wanted ? <PlaySpinner /> : <AnimatedIcon name="play" className="filled-icon" />}
        </button>
      ) : (
        <InertButton className={cn(ICON_BUTTON, 'play-button')}>
          <AnimatedIcon name="play" className="filled-icon" />
        </InertButton>
      )}
      <span className="transport-time">
        <strong>{STRINGS.time}</strong>
      </span>
      <span className="scrubber-story">
        {track ? (
          <span className="scrubber sk-scrub sk-scrub-real">
            {track.bars.map((bar, index) => (
              <span
                key={bar.left}
                className="sk-bar"
                style={cssVars({ '--sk-left': bar.left, '--sk-width': bar.width, '--sk-index': index })}
              />
            ))}
            {track.errors.map((x, index) => (
              <span key={`${x}-${index}`} className="sk-error" style={cssVars({ '--sk-left': x })} />
            ))}
            {track.broke ? (
              <span className="sk-break" style={cssVars({ '--sk-left': track.broke.x })}>
                <span className="break-flag-label">
                  <span>{STRINGS.broke}</span>
                  <span className="break-flag-time">{formatClock(track.broke.at)}</span>
                </span>
                <span className="break-flag-stem" />
              </span>
            ) : null}
          </span>
        ) : (
          <span className="scrubber sk-scrub" style={cssVars({ '--sk-gap': `${SEGMENT_GAP}px` })}>
            {SLOTS.slice(0, segments).map((slot, index) => (
              <span key={slot} className="sk-segment" style={cssVars({ '--sk-index': index })} />
            ))}
          </span>
        )}
        <ScrubberKeyHints />
      </span>
    </div>
  );
}

/** The steps rail: its heading with the count the opening page knew, then stand-in step rows. */
export function LoadingRail({ steps }: { steps: number | undefined }) {
  const rows = Math.min(steps ?? 5, MAX_RAIL_ROWS);
  return (
    <aside className="timeline-panel" aria-hidden="true">
      <div className="section-heading">
        <h2>{STRINGS.steps}</h2>
        {steps ? <span className="section-count">{STRINGS.stepCount(steps)}</span> : null}
      </div>
      <div className="sk-steps">
        {RAIL_WIDTHS.slice(0, rows).map((width) => (
          <div key={width} className="step sk-step">
            <span className="skeleton sk-step-icon" />
            <span className="skeleton" style={{ width: `${width}%` } satisfies CSSProperties} />
            <span className="skeleton skeleton-thin sk-step-time" />
          </div>
        ))}
      </div>
    </aside>
  );
}

/**
 * The open panel while loading: empty, at its final height. why: stand-in console lines read as real output and
 * pull the eye from the stage and the scrubber, which is where the replay arrives.
 */
export function LoadingPanel() {
  return <div className="sk-panel" aria-hidden="true" />;
}

/** The inspector's tab row: desktop's labels, or phones' icon tabs (Steps first when there are steps). */
export function LoadingTabs({ mobile, steps, tab }: { mobile: boolean; steps: number | undefined; tab: string }) {
  const tabs = commentsEnabled() ? [...STRINGS.tabs, STRINGS.comments] : STRINGS.tabs;
  const count = mobile ? tabs.length + (steps ? 1 : 0) : 0;
  return (
    <div className={mobile ? 'inspector-tabs sk-tabs-phone' : 'inspector-tabs sk-tabs'} aria-hidden="true">
      <div className="inspector-tablist">
        {mobile
          ? SLOTS.slice(0, count).map((slot) => (
              <span key={slot} className="inspector-tab sk-tab">
                <span className="skeleton sk-tab-icon" />
              </span>
            ))
          : tabs.map((label) => (
              <span key={label} className="inspector-tab sk-tab" data-active={label.toLowerCase() === tab ? '' : undefined}>
                {label}
              </span>
            ))}
      </div>
    </div>
  );
}

/** The thin line under the top bar after 1.2 s: indeterminate, or the share downloaded when the size is known. */
export function ProgressHint() {
  const progress = useLoadProgress();
  const share = progress?.total ? Math.min(1, progress.loaded / progress.total) : undefined;
  const { track, bar, visible } = useLoadingProgressMotion(share);
  return (
    <span
      ref={track}
      className="sk-progress"
      data-visible={visible || undefined}
      data-determinate={share === undefined ? undefined : ''}
      aria-hidden="true"
    >
      <span ref={bar} style={share === undefined ? undefined : { transform: `scaleX(${share})` }} />
    </span>
  );
}
