import { BreakFlag } from './BreakFlag.tsx';
import type { FocusSpot } from './focus-marks.ts';
import { useRef, useState } from 'react';

import type { ReplayStep } from '../../shared/replay.ts';
import type { ProjectedHighlight } from '../../shared/highlights.ts';
import type { ReplayError } from '../issues.ts';
import { useScrubberEngine } from '../hooks/use-scrubber-engine.ts';
import { useScrubberPresenceMotion } from '../hooks/use-scrubber-presence-motion.ts';
import { useLinkedTarget } from '../hooks/use-linked-target.ts';
import { usePlayer } from '../player.ts';
import { useSeekValue, useTrackWidth } from '../hooks/use-scrubber-value.ts';
import { FeatureScrubberOverlays } from '../plugins/features.tsx';
import { PluginTimelineTracks } from '../plugins/PluginSlots.tsx';
import { usePluginSnapshot } from '../plugins/PluginUi.tsx';
import { resolveSlot } from '../plugins/registry.ts';
import type { SlotDescriptor } from '../plugins/slots.ts';
import { useViewer } from './context.ts';
import { barBox, ERROR_NOTCH_GAP, notchX, scrubberMarks, scrubberSegments } from './scrubber-marks.ts';
import { ScrubberEvidence, ScrubberKeyHints } from './scrubber/Evidence.tsx';
import { ChapterLabels, ErrorNotches, FocusNotches, HighlightMarks, Segments } from './ScrubberParts.tsx';
import type { StoryChapter } from './story/outline.ts';
import './scrubber.css';
import './scrubber/story.css';

export { HOVER_INTENT_MS } from './scrubber/engine.ts';
/** The range thumb's centre travels from half its width to the width minus half its width; the bars match. */
const INSET = 6;

/**
 * The replay's story scrubber: chapter names above, one rounded bar per step (4 px tall at rest, 6 px under the
 * pointer, growing about the centre line), the network and error evidence below, and the keys that move around the
 * run under that. Past bars are full accent, the current one fills up to the playhead, future ones are neutral.
 * Under a mouse the hovered bar brightens and a bubble follows the pointer with a preview of that moment; resting on
 * a bar (hover intent) names its step ("0:01.9 · Type the email"). Hovering a request, console line or beat
 * elsewhere marks its moment here (linked-focus.ts). Errors are red notches on the bars.
 *
 * The native range input stays on top, invisible: it owns keys, assistive tech and mouse dragging and
 * gives the 28 px (40 px on touch) hit area. Everything that moves with the playhead or the pointer is
 * written straight to the DOM, so neither playback nor hovering re-renders React.
 */
const TRACKS_SLOT = 'viewer.scrubber.tracks';
const NO_STEPS: ReplayStep[] = [];
const NO_ERRORS: ReplayError[] = [];
const NO_HIGHLIGHTS: ProjectedHighlight[] = [];
const NO_SPOTS: readonly FocusSpot[] = [];
const NO_CHAPTERS: readonly StoryChapter[] = [];

/**
 * The seek bar's built-in tracks as `viewer.scrubber.tracks` items, so a host's hide applies to them as to plugin tracks
 * (which rank after these). Their geometry is fixed (steps shape the bars, errors notch them, highlights sit above), so
 * order only places plugin rows; a hidden steps track leaves one unbroken bar.
 */
const BUILTIN_TRACKS: readonly SlotDescriptor<undefined, null>[] = [
  { id: 'core:chapters', order: 50, render: () => null },
  { id: 'core:steps', order: 100, render: () => null },
  { id: 'core:errors', order: 200, render: () => null },
  { id: 'core:heat', order: 250, render: () => null },
  { id: 'core:network', order: 260, render: () => null },
  { id: 'core:highlights', order: 300, render: () => null },
];

export function Scrubber({ steps: allSteps, errors: allErrors }: { steps: ReplayStep[]; errors: ReplayError[] }) {
  const {
    highlights: allHighlights = NO_HIGHLIGHTS,
    tracks: viewTracks,
    focusSpots = NO_SPOTS,
    chapters: storyChapters = NO_CHAPTERS,
    source,
  } = useViewer();
  // why: a host's slot configuration changes the registry snapshot; reading it re-renders the bar with it.
  usePluginSnapshot();
  const tracks = new Set(
    resolveSlot(TRACKS_SLOT, BUILTIN_TRACKS, undefined)
      .map((track) => track.id)
      .filter((id) => !viewTracks || viewTracks.includes(id)),
  );
  const steps = tracks.has('core:steps') ? allSteps : NO_STEPS;
  const errors = tracks.has('core:errors') ? allErrors : NO_ERRORS;
  const highlights = tracks.has('core:highlights') ? allHighlights : NO_HIGHLIGHTS;
  const chapters = tracks.has('core:chapters') ? storyChapters : NO_CHAPTERS;
  const player = usePlayer();
  const root = useRef<HTMLDivElement>(null);
  useScrubberPresenceMotion(root);
  useLinkedTarget(player, allSteps);
  const input = useSeekValue(player, allSteps, allErrors[0]?.at);
  const width = useTrackWidth(root, INSET);
  const [selectedHighlight, setSelectedHighlight] = useState<string>();

  const segments = scrubberSegments(steps, player.duration, width);
  // Error notches: merged within 4 px, and moved out of any gap onto the nearest bar.
  const notchBoxes = segments.map((segment, index) => barBox(segment, index, segments.length, player.duration, width));
  const errorMarks = scrubberMarks([], errors, player.duration, width, ERROR_NOTCH_GAP).map((mark) => ({
    ...mark,
    x: notchX(mark.x, notchBoxes),
  }));

  // why: focus notches merge like error notches so a dense run stays readable; a merged notch names the first marker.
  const focusMarks = scrubberMarks(focusSpots, [], player.duration, width, ERROR_NOTCH_GAP).map((mark) => ({
    ...mark,
    x: notchX(mark.x, notchBoxes),
  }));

  const { bars, knob, anchor, bubble, time, label, thumb, linked, beginAnnotation, consumeDragClick } = useScrubberEngine(root, input, {
    player,
    steps,
    segments,
    errorMarks,
    width,
    inset: INSET,
    source,
  });

  return (
    <div className="scrubber-story">
      <div ref={root} className="scrubber" data-slot={TRACKS_SLOT}>
        <div className="scrubber-rail" aria-hidden="true">
          <div className="scrubber-key-ring" />
          <div ref={bars} className="scrubber-bars">
            <Segments segments={segments} width={width} />
            <ErrorNotches marks={errorMarks} />
            <FocusNotches marks={focusMarks} />
          </div>
        </div>
        <ChapterLabels chapters={chapters} width={width} duration={player.duration} flagX={errorMarks[0]?.x} />
        <div className="scrubber-evidence-rail">
          <ScrubberEvidence
            errorTimes={tracks.has('core:heat') && errors.length ? errors.map((error) => error.at) : undefined}
            network={tracks.has('core:network') ? source?.network : undefined}
            duration={player.duration}
            width={width}
          />
        </div>
        <input
          ref={input}
          type="range"
          min="0"
          max={player.duration}
          step="1"
          defaultValue={0}
          aria-label="Seek"
          onKeyDown={(event) => {
            // The value can lag the clock while playing (see above), so page jumps start from the playhead.
            if (event.key !== 'PageUp' && event.key !== 'PageDown') return;
            event.preventDefault();
            player.seek(player.getTime() + (event.key === 'PageUp' ? 1 : -1) * Math.max(1000, player.duration / 10));
          }}
        />
        <div className="scrubber-knob-rail" aria-hidden="true">
          <span ref={knob} className="scrubber-knob">
            <span className="scrubber-knob-visual" />
          </span>
          <span ref={linked} className="scrubber-linked" data-visible="false" />
        </div>
        <FeatureScrubberOverlays width={width} inset={INSET} />
        <PluginTimelineTracks width={width} inset={INSET} />
        <BreakFlag mark={errorMarks[0]} width={width} inset={INSET} />
        <HighlightMarks
          marks={highlights}
          width={width}
          duration={player.duration}
          selected={selectedHighlight}
          onPointerDown={beginAnnotation}
          onFocus={setSelectedHighlight}
          onSelect={(id, at) => {
            if (consumeDragClick()) return;
            setSelectedHighlight(id);
            player.seek(at);
          }}
        />
        <div ref={anchor} className="scrubber-bubble-anchor" aria-hidden="true">
          <div ref={bubble} className="scrubber-bubble" data-visible="false" data-kind="time" data-testid="scrubber-bubble">
            <div ref={thumb} className="scrubber-bubble-thumb" />
            <span className="scrubber-bubble-text">
              <span ref={time} className="scrubber-bubble-time" data-testid="scrubber-bubble-time" />
              <span ref={label} className="scrubber-bubble-label" data-testid="scrubber-bubble-label" />
            </span>
          </div>
        </div>
      </div>
      <ScrubberKeyHints />
    </div>
  );
}
