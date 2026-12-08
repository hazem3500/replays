import type { Playback } from '../../player.ts';
import { barBox, easeOut, segmentAt, segmentFill, type ScrubberSegment } from '../scrubber-marks.ts';

/** Discrete seeks glide the fill and knob to their new place this long (ease-out); drags and playback don't. */
const SEEK_GLIDE_MS = 220;
/** A run that opens mid-way (at its failure, a permalink) glides there from the start once, a little slower. */
export const OPEN_GLIDE_MS = 300;
/** After the last seek (a drag, a key, a jump) the knob stays this long, then fades. */
const KNOB_LINGER_MS = 800;
/** Players whose scrubber has drawn its opening moment: the opening glide runs once per player, not on every resize. */
const openedFor = new WeakSet<object>();

export interface FillInput {
  element: HTMLElement;
  bars: HTMLElement;
  knob: HTMLElement;
  player: Playback;
  segments: readonly ScrubberSegment[];
  width: number;
  reducedMotion: MediaQueryList;
  /** True while a pointer drags the strip: glides give way to the exact playhead. */
  dragging: () => boolean;
}

function createPainter(input: FillInput) {
  const { knob: knobEl, player, segments, width } = input;
  const duration = player.duration;
  const toX = (time: number) => (duration > 0 ? Math.min(1, Math.max(0, time / duration)) : 0) * width;
  const fillEls = [...input.bars.querySelectorAll<HTMLElement>('.scrubber-segment')].map((bar) =>
    bar.querySelector<HTMLElement>(':scope > *'),
  );
  const boxes = segments.map((segment, index) => barBox(segment, index, segments.length, duration, width));
  const fills = fillEls.map(() => -1);
  // why: the fills and knob show `drawn`, which trails the playhead only while a seek glides.
  let drawn = player.getTime();
  const knobX = (time: number) => {
    const index = segmentAt(segments, time);
    const box = boxes[index];
    const segment = segments[index];
    if (!box || !segment) return toX(time);
    return box.left + segmentFill(segment, time) * box.width;
  };
  const draw = (time: number) => {
    drawn = time;
    for (const [index, segment] of segments.entries()) {
      const value = segmentFill(segment, time);
      if (value === fills[index]) continue;
      fills[index] = value;
      const fillEl = fillEls[index];
      if (fillEl) fillEl.style.transform = `scaleX(${value})`;
    }
    knobEl.style.transform = `translate3d(${knobX(time)}px, 0, 0)`;
  };
  return { toX, knobX, draw, drawn: () => drawn };
}

function createSeeking(element: HTMLElement) {
  const root = element;
  let linger = 0;
  return {
    seeking: () => {
      root.dataset.seeking = '';
      window.clearTimeout(linger);
      linger = window.setTimeout(() => {
        delete root.dataset.seeking;
      }, KNOB_LINGER_MS);
    },
    destroy: () => window.clearTimeout(linger),
  };
}

/**
 * The played fill (one scaleX per bar) and the knob, written straight to the DOM. Discrete seeks glide from wherever the
 * fill is drawn; a new seek retargets the running glide, so key repeat never stacks animations.
 */
export function createFill(input: FillInput) {
  const { element: root, player, width, reducedMotion, dragging } = input;
  const { toX, knobX, draw, drawn } = createPainter(input);
  const linger = createSeeking(root);
  const { seeking } = linger;
  const glide = { frame: 0, start: 0, from: 0, ms: SEEK_GLIDE_MS };
  let seekFrom: number | null = null;
  const glideStep = () => {
    /* why: the clock starts on the first frame the glide is drawn in, not at the seek. The seek's own work (rrweb
       rendering the new moment) can hold the main thread longer than the glide lasts, and the glide must still be seen. */
    const now = performance.now();
    if (glide.start < 0) glide.start = now;
    const t = Math.min(1, (now - glide.start) / glide.ms);
    const goal = player.getTime();
    if (t >= 1 || dragging()) {
      glide.frame = 0;
      draw(goal);
      return;
    }
    draw(glide.from + (goal - glide.from) * easeOut(t));
    glide.frame = requestAnimationFrame(glideStep);
  };
  const stopGlide = () => {
    cancelAnimationFrame(glide.frame);
    glide.frame = 0;
  };
  const startGlide = (from: number, ms: number) => {
    glide.from = from;
    glide.start = -1;
    glide.ms = ms;
    draw(from);
    if (!glide.frame) glide.frame = requestAnimationFrame(glideStep);
  };
  return {
    knobX,
    stopGlide,
    seeking,
    onDiscreteSeek: () => {
      seeking();
      const goal = player.getTime();
      const from = glide.frame ? drawn() : (seekFrom ?? drawn());
      if (dragging() || reducedMotion.matches || Math.abs(toX(goal) - toX(from)) < 1) {
        stopGlide();
        draw(goal);
        return;
      }
      startGlide(from, SEEK_GLIDE_MS);
    },
    onTime: (time: number) => {
      if (glide.frame) return;
      // why: a seek notifies time listeners before seek listeners, so remember where the fill was for this task.
      if (seekFrom === null) {
        seekFrom = drawn();
        queueMicrotask(() => {
          seekFrom = null;
        });
      }
      draw(time);
    },
    open: () => {
      const openAt = player.getTime();
      if (width <= 0) {
        draw(openAt);
        return;
      }
      const first = !openedFor.has(player);
      openedFor.add(player);
      if (first && openAt > 0 && !reducedMotion.matches) {
        seeking();
        startGlide(0, OPEN_GLIDE_MS);
        return;
      }
      if (first && reducedMotion.matches) root.dataset.opening = 'fade';
      draw(openAt);
    },
    destroy: () => {
      stopGlide();
      linger.destroy();
    },
  };
}
