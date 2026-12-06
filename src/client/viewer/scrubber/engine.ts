import type { ReplayStep } from '../../../shared/replay.ts';
import type { Playback } from '../../player.ts';
import { clearLinkedFocus, getLinkedFocus, setLinkedFocus, subscribeLinkedFocus } from '../linked-focus.ts';
import { setPreviewTime } from '../preview-time.ts';
import {
  type HighlightSpot,
  resolveHover,
  runLabel,
  type ScrubberMark,
  type ScrubberSegment,
  segmentAt,
  snapIndex,
} from '../scrubber-marks.ts';
import { createBubble } from './bubble.ts';
import { createFill } from './fill.ts';
import { createHoverThumb, type ThumbSource } from './thumb.ts';

/** Hover intent for labels: rest this long (drifting at most STILL_TOLERANCE px) before the bubble names the step. */
export const HOVER_INTENT_MS = 500;
const STILL_TOLERANCE = 3;
/** An error dot this close (px) to the pointer is what a hover names, ahead of the step under it. */
const MARK_TOLERANCE = 5;
/** After a label goes, a neighbouring bar's (or dot's) label comes instantly for this long. */
const WARM_MS = 300;
/** While dragging, a bar boundary this close (px) captures the seek; Alt drags freely. */
const SNAP_PX = 4;
const ANNOTATION_DRAG_PX = 5;

export interface ScrubberElements {
  root: HTMLElement;
  range: HTMLInputElement;
  bars: HTMLElement;
  knob: HTMLElement;
  anchor: HTMLElement;
  bubble: HTMLElement;
  time: HTMLElement;
  label: HTMLElement;
  thumb: HTMLElement;
  linked: HTMLElement;
}

export interface ScrubberEngineInput {
  elements: ScrubberElements;
  player: Playback;
  steps: readonly ReplayStep[];
  segments: readonly ScrubberSegment[];
  errorMarks: readonly ScrubberMark[];
  width: number;
  inset: number;
  /** The recording, for the hover preview; absent keeps the bubble to its label. */
  source?: ThumbSource | undefined;
  /** Annotation markers start a scrub through this; it is set while the engine runs. */
  annotation: { begin?: ((event: PointerEvent) => void) | undefined; ignoreClick: boolean };
}

const markerOf = (event: Event) =>
  event.target instanceof Element ? event.target.closest<HTMLElement>('.scrubber-highlight-marker') : null;

/**
 * The scrubber's interaction engine: plain listeners writing straight to the DOM, so neither playback nor hovering
 * re-renders React. Returns its teardown.
 */
export function startScrubberEngine({
  elements,
  player,
  steps,
  segments,
  errorMarks,
  width,
  inset,
  source,
  annotation,
}: ScrubberEngineInput) {
  const { root: element, range } = elements;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const duration = player.duration;
  const toX = (time: number) => (duration > 0 ? Math.min(1, Math.max(0, time / duration)) : 0) * width;
  const toTime = (x: number) => (width > 0 ? Math.round((x / width) * duration) : 0);
  const pointerX = (clientX: number) => Math.min(width, Math.max(0, clientX - element.getBoundingClientRect().left - inset));
  const barEls = [...elements.bars.querySelectorAll<HTMLElement>('.scrubber-segment')];
  const boundaryAts = segments.slice(1).map((segment) => segment.start);
  const boundaryXs = boundaryAts.map(toX);

  let scrubbing = false;
  let hovering = false;
  let lastPointerX = 0;
  /** A keyboard seek just landed on a step and the bubble names it. */
  let landed = false;
  let keyed = false;

  const bubble = createBubble(elements, inset, width + inset * 2, reducedMotion);
  const fill = createFill({
    element,
    bars: elements.bars,
    knob: elements.knob,
    player,
    segments,
    width,
    reducedMotion,
    dragging: () => scrubbing,
  });
  const thumb = source && !window.matchMedia('(pointer: coarse)').matches ? createHoverThumb(elements.thumb, source) : undefined;
  const hide = () => {
    landed = false;
    bubble.hide();
  };
  /** Asks the hover preview for `time`; the first time it draws, the bubble grows to hold it. */
  const preview = (time: number) => {
    if (!thumb?.request(time)) {
      if (elements.bubble.dataset.thumb) {
        delete elements.bubble.dataset.thumb;
        bubble.remeasure();
      }
      return;
    }
    if (!elements.bubble.dataset.thumb) {
      elements.bubble.dataset.thumb = '';
      bubble.remeasure();
    }
  };
  const noPreview = () => {
    if (!elements.bubble.dataset.thumb) return;
    delete elements.bubble.dataset.thumb;
    bubble.remeasure();
  };

  const paint = () => {
    const time = player.getTime();
    fill.onTime(time);
    if (!scrubbing) return;
    // why: a finger has no hover intent to name steps, so a touch drag names the step under it as it goes.
    const touchLabel = element.dataset.scrubbing === 'mouse' ? '' : (segments[segmentAt(segments, time)]?.label ?? '');
    bubble.write(time, touchLabel, touchLabel ? 'step' : 'time');
    bubble.show(fill.knobX(time), true);
    setPreviewTime(time);
  };

  // ---- Hover: the hovered bar, the bubble and hover intent (mouse only; touch has no hover) ----
  let hoveredBar = -1;
  const setHoveredBar = (index: number) => {
    if (index === hoveredBar) return;
    const before = barEls[hoveredBar];
    if (before) delete before.dataset.hover;
    const next = barEls[index];
    if (next) next.dataset.hover = '';
    hoveredBar = index;
  };
  let spots: HighlightSpot[] = [];
  const readSpots = () => {
    const origin = element.getBoundingClientRect().left + inset;
    return [...element.querySelectorAll<HTMLElement>('.scrubber-highlight-marker')].map((marker) => {
      const box = marker.getBoundingClientRect();
      return { x: box.left + box.width / 2 - origin, at: Number(marker.dataset.at), label: marker.dataset.label ?? '' };
    });
  };
  /** What the pointer is over: a highlight marker, else an error dot close by (`e3`), else the bar under it (`s1`), or ''. */
  const targetAt = (at: number) => {
    spots = readSpots();
    const bar = segmentAt(segments, toTime(at));
    return resolveHover(spots, [...errorMarks], at, bar >= 0 && segments[bar]?.label ? bar : -1, MARK_TOLERANCE);
  };
  const intent = { timer: 0, key: '', anchor: 0, shown: '', warmUntil: 0 };
  const clearIntent = (warm: boolean) => {
    window.clearTimeout(intent.timer);
    intent.timer = 0;
    intent.key = '';
    intent.warmUntil = warm && intent.shown ? performance.now() + WARM_MS : warm ? intent.warmUntil : 0;
    intent.shown = '';
  };
  const hoverAt = (time: number) => {
    setPreviewTime(time);
    setLinkedFocus({ at: time, source: 'scrubber' });
    preview(time);
  };
  const renderHover = () => {
    const index = Number(intent.shown.slice(1));
    const highlight = intent.shown.startsWith('h') ? spots[index] : undefined;
    if (highlight) {
      bubble.write(highlight.at, highlight.label, 'highlight');
      bubble.show(highlight.x);
      hoverAt(highlight.at);
      return;
    }
    const error = intent.shown.startsWith('e') ? errorMarks[index] : undefined;
    if (error) {
      bubble.write(error.at, error.label, 'error');
      bubble.show(error.x);
      hoverAt(error.at);
      return;
    }
    const time = toTime(lastPointerX);
    const bar = intent.shown.startsWith('s') ? segments[index] : undefined;
    bubble.write(time, bar?.label ?? '', bar ? 'step' : 'time');
    bubble.show(lastPointerX);
    hoverAt(time);
  };
  const onHover = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' || scrubbing) return;
    delete elements.bubble.dataset.instant;
    landed = false;
    hovering = true;
    const at = pointerX(event.clientX);
    lastPointerX = at;
    setHoveredBar(segmentAt(segments, toTime(at)));
    const key = targetAt(at);
    if (!key) {
      if (intent.shown || intent.timer) clearIntent(true);
    } else if (key !== intent.shown) {
      if (intent.shown || performance.now() < intent.warmUntil) {
        // why: warm, so a neighbour's label swaps in at once.
        window.clearTimeout(intent.timer);
        intent.timer = 0;
        intent.shown = key;
      } else if (!(intent.timer && intent.key === key && Math.abs(at - intent.anchor) <= STILL_TOLERANCE)) {
        window.clearTimeout(intent.timer);
        intent.key = key;
        intent.anchor = at;
        intent.timer = window.setTimeout(() => {
          intent.timer = 0;
          intent.shown = key;
          if (hovering && !scrubbing) renderHover();
        }, HOVER_INTENT_MS);
      }
    }
    renderHover();
  };
  const onLeave = () => {
    if (scrubbing) return;
    hovering = false;
    clearIntent(false);
    setHoveredBar(-1);
    hide();
    noPreview();
    setPreviewTime(null);
    clearLinkedFocus('scrubber');
  };

  // ---- Evidence hovered elsewhere: a stem marks its moment on the bars ----
  const showLinked = () => {
    const focus = getLinkedFocus();
    if (!focus || focus.source === 'scrubber') {
      elements.linked.dataset.visible = 'false';
      return;
    }
    elements.linked.style.transform = `translate3d(${toX(focus.at)}px, 0, 0)`;
    elements.linked.dataset.visible = 'true';
  };

  // ---- Pressing and dragging ----
  let alt = false;
  /** A seek from a pointer drag: within SNAP_PX of a bar boundary it lands on the boundary exactly (Alt drags freely). */
  const dragSeek = (ms: number) => {
    const near = alt ? -1 : snapIndex(boundaryXs, toX(ms), SNAP_PX);
    player.seek(boundaryAts[near] ?? ms);
  };
  // why: a native range only moves when you hit its (invisible) thumb, so on touch the whole strip seeks to the finger.
  const seekTo = (clientX: number) => dragSeek(toTime(pointerX(clientX)));
  const onInput = () => {
    const value = Number(range.value);
    if (scrubbing) dragSeek(value);
    else player.seek(value);
  };
  const trackAlt = (event: PointerEvent | KeyboardEvent) => {
    alt = event.altKey;
  };
  let pointer = -1;
  let annotationPointer = false;
  let annotationStartX = 0;
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    pointer = event.pointerId;
    alt = event.altKey;
    fill.stopGlide();
    player.beginScrub();
    clearIntent(false);
    delete elements.bubble.dataset.instant;
    landed = false;
    keyed = false;
    scrubbing = true;
    element.dataset.scrubbing = event.pointerType;
    setHoveredBar(-1);
    noPreview();
    const at = pointerX(event.clientX);
    bubble.write(toTime(at), '', 'time');
    bubble.show(at, true);
    setPreviewTime(toTime(at));
    if (event.pointerType === 'mouse') return;
    if (!annotationPointer) range.setPointerCapture(event.pointerId);
    seekTo(event.clientX);
  };
  const onDrag = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return;
    if (annotationPointer && Math.abs(event.clientX - annotationStartX) >= ANNOTATION_DRAG_PX) annotation.ignoreClick = true;
    if (event.pointerType !== 'mouse' && range.hasPointerCapture(event.pointerId)) seekTo(event.clientX);
  };
  const onAnnotationMove = (event: PointerEvent) => {
    if (!annotationPointer || event.pointerId !== pointer) return;
    if (Math.abs(event.clientX - annotationStartX) >= ANNOTATION_DRAG_PX) {
      annotation.ignoreClick = true;
      seekTo(event.clientX);
    }
  };
  const onUp = (event: PointerEvent) => {
    if (!scrubbing || event.pointerId !== pointer) return;
    pointer = -1;
    annotationPointer = false;
    scrubbing = false;
    delete element.dataset.scrubbing;
    fill.seeking();
    player.endScrub();
    if (event.pointerType === 'mouse' && element.matches(':hover')) {
      hovering = true;
      lastPointerX = pointerX(event.clientX);
      setHoveredBar(segmentAt(segments, toTime(lastPointerX)));
      renderHover();
    } else {
      hovering = false;
      hide();
      setPreviewTime(null);
    }
    if (annotation.ignoreClick)
      window.setTimeout(() => {
        annotation.ignoreClick = false;
      }, 0);
  };
  annotation.begin = (event) => {
    annotationPointer = true;
    annotationStartX = event.clientX;
    onDown(event);
  };

  // ---- Keyboard: no hover bubble, except naming a step a key lands exactly on ----
  const onKey = () => {
    keyed = true;
  };
  const onKeyUp = () => {
    keyed = false;
  };
  const onSeek = () => {
    if (scrubbing || hovering || !keyed || document.activeElement !== range) return;
    keyed = false;
    const time = player.getTime();
    const step = steps.find((candidate) => Math.abs(candidate.at - time) < 1);
    if (!step) {
      if (landed) hide();
      return;
    }
    elements.bubble.dataset.instant = '';
    bubble.write(time, runLabel([step.label]), 'step');
    bubble.show(fill.knobX(time), true);
    landed = true;
  };
  const onBlur = () => {
    keyed = false;
    if (landed) hide();
  };
  const onMarkerFocus = (event: FocusEvent) => {
    const marker = markerOf(event);
    if (!marker || scrubbing || !marker.matches(':focus-visible')) return;
    const box = marker.getBoundingClientRect();
    elements.bubble.dataset.instant = '';
    bubble.write(Number(marker.dataset.at), marker.dataset.label ?? '', 'highlight');
    bubble.show(box.left + box.width / 2 - element.getBoundingClientRect().left - inset, true);
    landed = true;
  };
  const onMarkerBlur = (event: FocusEvent) => {
    if (markerOf(event) && landed && !hovering) hide();
  };

  fill.open();
  showLinked();
  const offTime = player.subscribeTime(paint);
  const offSeek = player.subscribeSeek(onSeek);
  const offGlide = player.subscribeSeek(() => fill.onDiscreteSeek());
  const offLinked = subscribeLinkedFocus(showLinked);
  const listeners: Array<[EventTarget, string, EventListener, boolean?]> = [
    [element, 'pointermove', onHover as EventListener],
    [element, 'pointerleave', onLeave],
    [range, 'pointerdown', onDown as EventListener],
    [range, 'pointermove', onDrag as EventListener],
    [range, 'input', onInput],
    [range, 'keydown', onKey],
    [range, 'keyup', onKeyUp],
    [range, 'blur', onBlur],
    [element, 'focusin', onMarkerFocus as EventListener],
    [element, 'focusout', onMarkerBlur as EventListener],
    [window, 'pointerup', onUp as EventListener, true],
    [window, 'pointercancel', onUp as EventListener, true],
    [window, 'pointermove', onAnnotationMove as EventListener, true],
    [window, 'pointermove', trackAlt as EventListener, true],
    [window, 'keydown', trackAlt as EventListener, true],
    [window, 'keyup', trackAlt as EventListener, true],
  ];
  for (const [target, type, listener, capture] of listeners) target.addEventListener(type, listener, capture);
  return () => {
    offTime();
    offSeek();
    offGlide();
    offLinked();
    for (const [target, type, listener, capture] of listeners) target.removeEventListener(type, listener, capture);
    fill.destroy();
    bubble.destroy();
    thumb?.destroy();
    window.clearTimeout(intent.timer);
    if (scrubbing) player.endScrub();
    annotation.begin = undefined;
    setPreviewTime(null);
    clearLinkedFocus('scrubber');
  };
}
