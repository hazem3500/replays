import { setPreviewTime } from '../preview-time.ts';
import { segmentAt, snapIndex } from '../scrubber-marks.ts';
import type { EngineContext } from './engine-context.ts';
import type { Hover } from './hover.ts';

/** While dragging, a bar boundary this close (px) captures the seek; Alt drags freely. */
const SNAP_PX = 4;
const ANNOTATION_DRAG_PX = 5;

function createSeeker(ctx: EngineContext) {
  const { elements, player, segments, state, toX, toTime, pointerX } = ctx;
  const { range } = elements;
  const boundaryAts = segments.slice(1).map((segment) => segment.start);
  const boundaryXs = boundaryAts.map(toX);
  let alt = false;
  // why: within SNAP_PX of a bar boundary a drag lands on the boundary exactly; Alt drags freely.
  const dragSeek = (ms: number) => {
    const near = alt ? -1 : snapIndex(boundaryXs, toX(ms), SNAP_PX);
    player.seek(boundaryAts[near] ?? ms);
  };
  return {
    // why: a native range only moves when you hit its (invisible) thumb, so on touch the whole strip seeks to the finger.
    seekTo: (clientX: number) => dragSeek(toTime(pointerX(clientX))),
    setAlt: (next: boolean) => {
      alt = next;
    },
    onInput: () => {
      const value = Number(range.value);
      if (state.scrubbing) dragSeek(value);
      else player.seek(value);
    },
  };
}

/** Pointer scrubbing: mouse drags move the native range, touch seeks to the finger, annotation markers can start a drag. */
export function createDrag(ctx: EngineContext, hover: Hover) {
  const { elements, player, segments, state, update, fill, bubble, annotation: gate, toTime, pointerX, noPreview, hide } = ctx;
  const { root: element, range } = elements;
  const seeker = createSeeker(ctx);
  let pointer = -1;
  let annotationPointer = false;
  let annotationStartX = 0;
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    pointer = event.pointerId;
    seeker.setAlt(event.altKey);
    fill.stopGlide();
    player.beginScrub();
    hover.clearIntent(false);
    delete elements.bubble.dataset.instant;
    update({ landed: false, keyed: false, scrubbing: true });
    element.dataset.scrubbing = event.pointerType;
    hover.setHoveredBar(-1);
    noPreview();
    const at = pointerX(event.clientX);
    bubble.write(toTime(at), '', 'time');
    bubble.show(at, true);
    setPreviewTime(toTime(at));
    if (event.pointerType === 'mouse') return;
    if (!annotationPointer) range.setPointerCapture(event.pointerId);
    seeker.seekTo(event.clientX);
  };
  const onUp = (event: PointerEvent) => {
    if (!state.scrubbing || event.pointerId !== pointer) return;
    pointer = -1;
    annotationPointer = false;
    update({ scrubbing: false });
    delete element.dataset.scrubbing;
    fill.seeking();
    player.endScrub();
    if (event.pointerType === 'mouse' && element.matches(':hover')) {
      const at = pointerX(event.clientX);
      update({ hovering: true, lastPointerX: at });
      hover.setHoveredBar(segmentAt(segments, toTime(at)));
      hover.renderHover();
    } else {
      update({ hovering: false });
      hide();
      setPreviewTime(null);
    }
    if (gate.ignoreClick)
      window.setTimeout(() => {
        gate.ignoreClick = false;
      }, 0);
  };
  gate.begin = (event) => {
    annotationPointer = true;
    annotationStartX = event.clientX;
    onDown(event);
  };
  return {
    onDown,
    onUp,
    onInput: seeker.onInput,
    onDrag: (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      if (annotationPointer && Math.abs(event.clientX - annotationStartX) >= ANNOTATION_DRAG_PX) gate.ignoreClick = true;
      if (event.pointerType !== 'mouse' && range.hasPointerCapture(event.pointerId)) seeker.seekTo(event.clientX);
    },
    onAnnotationMove: (event: PointerEvent) => {
      if (!annotationPointer || event.pointerId !== pointer) return;
      if (Math.abs(event.clientX - annotationStartX) >= ANNOTATION_DRAG_PX) {
        gate.ignoreClick = true;
        seeker.seekTo(event.clientX);
      }
    },
    trackAlt: (event: PointerEvent | KeyboardEvent) => seeker.setAlt(event.altKey),
    destroy: () => {
      gate.begin = undefined;
    },
  };
}
