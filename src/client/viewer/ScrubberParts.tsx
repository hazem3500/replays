import { formatClock } from '../../shared/replay.ts';
import type { ProjectedHighlight } from '../../shared/highlights.ts';
import { highlightEdge, highlightTargetOffsets } from '../highlights-layout.ts';
import { useHighlightTargetSize } from '../hooks/use-highlight-target-size.ts';
import { cssVars } from '../lib/css-vars.ts';
import { usePlayer } from '../player.ts';
import { barBox, type ScrubberMark, type ScrubberSegment } from './scrubber-marks.ts';
import type { StoryChapter } from './story/outline.ts';
import './scrubber-chapters.css';

/** The least room (px) a chapter name takes, ellipsis included; a chapter with less keeps its tick only. */
const CHAPTER_MIN_PX = 40;
/** The widest a chapter name grows before it ends in an ellipsis. */
const CHAPTER_MAX_PX = 140;
/** Half the "Broke here" label plus a gap; matches BreakFlag's centred label. */
const FLAG_LABEL_HALF = 68;

function devicePixel(value: number) {
  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  return Math.round(value * dpr) / dpr;
}

export function HighlightMarks({
  marks,
  width,
  duration,
  selected,
  onPointerDown,
  onFocus,
  onSelect,
}: {
  marks: ProjectedHighlight[];
  width: number;
  duration: number;
  selected?: string | undefined;
  onPointerDown: (event: PointerEvent) => void;
  onFocus: (id: string) => void;
  onSelect: (id: string, at: number) => void;
}) {
  const targetSize = useHighlightTargetSize();
  if (width <= 0 || duration <= 0 || marks.length === 0) return null;
  const x = (time: number) => Math.min(width, Math.max(0, (time / duration) * width));
  const markers = marks.flatMap((mark) => {
    const from = mark.kind === 'point' ? mark.at : mark.from;
    const to = mark.kind === 'point' ? mark.at : mark.to;
    return [from, ...(mark.kind === 'period' ? [to] : [])].map((at, index) => ({ mark, at, index, x: x(at) }));
  });
  const offsets = highlightTargetOffsets(
    markers.map((marker) => marker.x),
    width,
    targetSize,
  );
  let markerIndex = 0;
  return (
    <div className="scrubber-highlight-layer" data-testid="scrubber-highlights">
      {marks.map((mark) => {
        const from = mark.kind === 'point' ? mark.at : mark.from;
        const to = mark.kind === 'point' ? mark.at : mark.to;
        const label = mark.label?.trim();
        const title = `${mark.kind === 'point' ? 'Point highlight' : 'Period highlight'}${label ? `: ${label}` : ''}`;
        return (
          <span key={`${mark.id}-${mark.kind === 'period' ? mark.part : 'point'}`} className="scrubber-highlight" data-kind={mark.kind}>
            {mark.kind === 'period' ? (
              <span
                className="scrubber-highlight-band"
                aria-hidden="true"
                style={{ left: `${x(from)}px`, width: `${Math.max(2, x(to) - x(from))}px` }}
              />
            ) : null}
            {[from, ...(mark.kind === 'period' ? [to] : [])].map((at, index) => {
              const targetOffset = offsets[markerIndex++] ?? 0;
              const edge = highlightEdge(mark.kind, index);
              return (
                <button
                  key={`${mark.id}-${edge ?? 'point'}`}
                  type="button"
                  className="scrubber-highlight-marker"
                  data-kind={mark.kind}
                  data-edge={edge}
                  data-selected={selected === mark.id || undefined}
                  aria-label={`${title} at ${formatClock(at)}`}
                  aria-pressed={selected === mark.id}
                  data-at={at}
                  data-label={label ?? ''}
                  style={cssVars({ '--target-offset': `${targetOffset}px` }, { left: `${x(at)}px` })}
                  onFocus={() => onFocus(mark.id)}
                  onPointerDown={(event) => onPointerDown(event.nativeEvent)}
                  onClick={() => onSelect(mark.id, at)}
                >
                  <span className="scrubber-highlight-glyph" aria-hidden="true" />
                  {selected === mark.id && label && (mark.kind === 'point' || (mark.part === 0 && index === 0)) ? (
                    <span className="scrubber-highlight-label">{label}</span>
                  ) : null}
                </button>
              );
            })}
          </span>
        );
      })}
    </div>
  );
}

/** The bars, each with its fill; positioned in whole device pixels so their caps and gaps stay sharp. */
export function Segments({ segments, width }: { segments: ScrubberSegment[]; width: number }) {
  const player = usePlayer();
  if (width <= 0) return null;
  return segments.map((segment, index) => {
    const box = barBox(segment, index, segments.length, player.duration, width);
    const left = devicePixel(box.left);
    return (
      <div
        key={`${segment.start}-${segment.first}`}
        className="scrubber-segment"
        data-testid="scrubber-segment"
        style={{ left: `${left}px`, width: `${Math.max(1, devicePixel(box.left + box.width) - left)}px` }}
      >
        <div className="scrubber-segment-fill" />
        <div className="scrubber-segment-hover" />
      </div>
    );
  });
}

/** Focus markers as notches, merged like error notches; a merged notch names its first marker. */
export function FocusNotches({ marks }: { marks: ScrubberMark[] }) {
  return marks.map((mark) => (
    <span
      key={`${mark.at}-${mark.x}`}
      role="img"
      className="focus-notch"
      data-testid="focus-marker"
      aria-label={`Focus: ${mark.label} at ${formatClock(mark.at)}`}
      style={{ left: `${devicePixel(mark.x - 1)}px` }}
    />
  ));
}

/**
 * Errors as notches on the bars (like ad marks on a video timeline): 2 px of red at the error's time,
 * above the fill, growing with the bars. Merged errors are one notch; the hover bubble gives the count.
 */
export function ErrorNotches({ marks }: { marks: ScrubberMark[] }) {
  return marks.map((mark) => (
    <span
      key={`${mark.at}-${mark.x}`}
      role="img"
      className="error-notch"
      data-testid="error-marker"
      aria-label={`${mark.label} at ${formatClock(mark.at)}`}
      style={{ left: `${devicePixel(mark.x - 1)}px` }}
    />
  ));
}

const UNNAMED_CHAPTER = 'The run';

/**
 * The run's pages under the bars: a tick and a quiet name at each page change ("Checkout"), so the seek bar reads as
 * chapters. A run that names at least one page draws them; a name without room keeps only its tick.
 */
export function ChapterLabels({
  chapters,
  width,
  duration,
  flagX,
}: {
  chapters: readonly StoryChapter[];
  width: number;
  duration: number;
  /** Where the "Broke here" flag stands: a name never runs under its label. */
  flagX?: number | undefined;
}) {
  // why: one page still names itself so the reserved row reads, but a run with no pages has nothing to name.
  if (width <= 0 || duration <= 0 || !chapters.some((chapter) => chapter.name !== UNNAMED_CHAPTER)) return null;
  const xs = chapters.map((chapter) => Math.min(width, Math.max(0, (chapter.start / duration) * width)));
  return (
    <div className="scrubber-chapters" aria-hidden="true" data-testid="scrubber-chapters">
      {chapters.map((chapter, index) => {
        const x = xs[index] ?? 0;
        const next = xs[index + 1] ?? width;
        const place = chapterNamePlace(x, next, flagX);
        return (
          <span
            key={`${chapter.start}-${chapter.name}`}
            className="scrubber-chapter"
            data-failing={chapter.failing || undefined}
            style={{ left: `${devicePixel(x)}px` }}
          >
            {place ? (
              <span className="scrubber-chapter-name" style={{ translate: `${place.offset}px 0`, maxWidth: `${place.room}px` }}>
                {chapter.name}
              </span>
            ) : null}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Where a chapter's name goes, relative to its tick: right after the tick, or, when the "Broke here" label stands on
 * that spot, just past the label. Undefined when neither has room, so every chapter that can be named is.
 */
export function chapterNamePlace(x: number, next: number, flagX: number | undefined) {
  const fit = (offset: number, end: number) => {
    const room = Math.min(CHAPTER_MAX_PX, end - x - offset - 6);
    return room >= CHAPTER_MIN_PX ? { offset, room } : undefined;
  };
  if (flagX === undefined || flagX + FLAG_LABEL_HALF <= x || flagX >= next) return fit(0, next);
  return fit(0, flagX - FLAG_LABEL_HALF) ?? fit(flagX + FLAG_LABEL_HALF - x, next);
}
