import { clearLinkedFocus, setLinkedFocus } from '../linked-focus.ts';
import { setPreviewTime } from '../preview-time.ts';
import { type HighlightSpot, resolveHover, segmentAt } from '../scrubber-marks.ts';
import type { EngineContext } from './engine-context.ts';

/** Hover intent for labels: rest this long (drifting at most STILL_TOLERANCE px) before the bubble names the step. */
export const HOVER_INTENT_MS = 500;
const STILL_TOLERANCE = 3;
/** An error dot this close (px) to the pointer is what a hover names, ahead of the step under it. */
const MARK_TOLERANCE = 5;
/** After a label goes, a neighbouring bar's (or dot's) label comes instantly for this long. */
const WARM_MS = 300;

function createTargets(ctx: EngineContext) {
  const { elements, segments, errorMarks, inset, toTime } = ctx;
  const element = elements.root;
  const barEls = [...elements.bars.querySelectorAll<HTMLElement>('.scrubber-segment')];
  let hoveredBar = -1;
  let spots: HighlightSpot[] = [];
  const readSpots = () => {
    const origin = element.getBoundingClientRect().left + inset;
    return [...element.querySelectorAll<HTMLElement>('.scrubber-highlight-marker')].map((marker) => {
      const box = marker.getBoundingClientRect();
      return { x: box.left + box.width / 2 - origin, at: Number(marker.dataset.at), label: marker.dataset.label ?? '' };
    });
  };
  return {
    spotAt: (index: number) => spots[index],
    setHoveredBar: (index: number) => {
      if (index === hoveredBar) return;
      const before = barEls[hoveredBar];
      if (before) delete before.dataset.hover;
      const next = barEls[index];
      if (next) next.dataset.hover = '';
      hoveredBar = index;
    },
    // invariant: a highlight marker wins over an error dot close by (`e3`), which wins over the bar under it (`s1`).
    targetAt: (at: number) => {
      spots = readSpots();
      const bar = segmentAt(segments, toTime(at));
      return resolveHover(spots, [...errorMarks], at, bar >= 0 && segments[bar]?.label ? bar : -1, MARK_TOLERANCE);
    },
  };
}

type Targets = ReturnType<typeof createTargets>;

function createRender(ctx: EngineContext, targets: Targets, shown: () => string) {
  const { segments, errorMarks, bubble, state, toTime, preview } = ctx;
  const hoverAt = (time: number) => {
    setPreviewTime(time);
    setLinkedFocus({ at: time, source: 'scrubber' });
    preview(time);
  };
  return () => {
    const key = shown();
    const index = Number(key.slice(1));
    const highlight = key.startsWith('h') ? targets.spotAt(index) : undefined;
    if (highlight) {
      bubble.write(highlight.at, highlight.label, 'highlight');
      bubble.show(highlight.x);
      hoverAt(highlight.at);
      return;
    }
    const error = key.startsWith('e') ? errorMarks[index] : undefined;
    if (error) {
      bubble.write(error.at, error.label, error.kind === 'slow' ? 'slow' : 'error');
      bubble.show(error.x);
      hoverAt(error.at);
      return;
    }
    const time = toTime(state.lastPointerX);
    const bar = key.startsWith('s') ? segments[index] : undefined;
    bubble.write(time, bar?.label ?? '', bar ? 'step' : 'time');
    bubble.show(state.lastPointerX);
    hoverAt(time);
  };
}

function createIntent({ state }: EngineContext) {
  const intent = { timer: 0, key: '', anchor: 0, shown: '', warmUntil: 0 };
  const cancel = () => {
    window.clearTimeout(intent.timer);
    intent.timer = 0;
  };
  const clear = (warm: boolean) => {
    cancel();
    intent.key = '';
    if (warm && intent.shown) intent.warmUntil = performance.now() + WARM_MS;
    else if (!warm) intent.warmUntil = 0;
    intent.shown = '';
  };
  // why: a target under the pointer shows at once when warm, else after the pointer rests on it.
  const follow = (key: string | null | undefined, at: number, fire: () => void) => {
    if (!key) {
      if (intent.shown || intent.timer) clear(true);
      return;
    }
    if (key === intent.shown) return;
    if (intent.shown || performance.now() < intent.warmUntil) {
      // why: warm, so a neighbour's label swaps in at once.
      cancel();
      intent.shown = key;
    } else if (!(intent.timer && intent.key === key && Math.abs(at - intent.anchor) <= STILL_TOLERANCE)) {
      window.clearTimeout(intent.timer);
      intent.key = key;
      intent.anchor = at;
      intent.timer = window.setTimeout(() => {
        intent.timer = 0;
        intent.shown = key;
        if (state.hovering && !state.scrubbing) fire();
      }, HOVER_INTENT_MS);
    }
  };
  return { shown: () => intent.shown, clear, follow, cancel };
}

/** Pointer hover over the strip: names the step, error or highlight under it once it rests, and previews that moment. */
export function createHover(ctx: EngineContext) {
  const { elements, state, update, pointerX, toTime, segments, hide, noPreview } = ctx;
  const targets = createTargets(ctx);
  const intent = createIntent(ctx);
  const render = createRender(ctx, targets, intent.shown);
  return {
    renderHover: render,
    clearIntent: intent.clear,
    setHoveredBar: targets.setHoveredBar,
    onHover: (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || state.scrubbing) return;
      delete elements.bubble.dataset.instant;
      const at = pointerX(event.clientX);
      update({ landed: false, hovering: true, lastPointerX: at });
      targets.setHoveredBar(segmentAt(segments, toTime(at)));
      intent.follow(targets.targetAt(at), at, render);
      render();
    },
    onLeave: () => {
      if (state.scrubbing) return;
      update({ hovering: false });
      intent.clear(false);
      targets.setHoveredBar(-1);
      hide();
      noPreview();
      setPreviewTime(null);
      clearLinkedFocus('scrubber');
    },
    destroy: intent.cancel,
  };
}

export type Hover = ReturnType<typeof createHover>;
