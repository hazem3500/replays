import { clearLinkedFocus } from '../linked-focus.ts';
import { setPreviewTime } from '../preview-time.ts';
import { segmentAt } from '../scrubber-marks.ts';
import { createDrag } from './drag.ts';
import { createEngineContext } from './engine-context.ts';
import type { ScrubberEngineInput } from './engine-types.ts';
import { createHover } from './hover.ts';
import { createLanding } from './landing.ts';
import { startLinkedMark } from './linked-mark.ts';
import { on, onWindow } from './listen.ts';

export { HOVER_INTENT_MS } from './hover.ts';

function createPaint(ctx: ReturnType<typeof createEngineContext>) {
  const { elements, player, segments, state, fill, bubble } = ctx;
  return () => {
    const time = player.getTime();
    fill.onTime(time);
    if (!state.scrubbing) return;
    // why: a finger has no hover intent to name steps, so a touch drag names the step under it as it goes.
    const touchLabel = elements.root.dataset.scrubbing === 'mouse' ? '' : (segments[segmentAt(segments, time)]?.label ?? '');
    bubble.write(time, touchLabel, touchLabel ? 'step' : 'time');
    bubble.show(fill.knobX(time), true);
    setPreviewTime(time);
  };
}

/**
 * The scrubber's interaction engine: plain listeners writing straight to the DOM, so neither playback nor hovering
 * re-renders React. Returns its teardown.
 */
export function startScrubberEngine(input: ScrubberEngineInput) {
  const ctx = createEngineContext(input);
  const { elements, player, fill, bubble, thumb, state, toX, noPreview } = ctx;
  const { root: element, range } = elements;
  const hover = createHover(ctx);
  const drag = createDrag(ctx, hover);
  const landing = createLanding(ctx);
  fill.open();
  const offTime = player.subscribeTime(createPaint(ctx));
  const offSeek = player.subscribeSeek(landing.onSeek);
  const offGlide = player.subscribeSeek(() => fill.onDiscreteSeek());
  const offLinked = startLinkedMark(elements.linked, toX);
  const offs = [
    on(element, 'pointermove', hover.onHover),
    on(element, 'pointerleave', hover.onLeave),
    on(range, 'pointerdown', drag.onDown),
    on(range, 'pointermove', drag.onDrag),
    on(range, 'input', drag.onInput),
    on(range, 'keydown', landing.onKey),
    on(range, 'keyup', landing.onKeyUp),
    on(range, 'blur', landing.onBlur),
    on(element, 'focusin', landing.onMarkerFocus),
    on(element, 'focusout', landing.onMarkerBlur),
    onWindow('pointerup', drag.onUp),
    onWindow('pointercancel', drag.onUp),
    onWindow('pointermove', drag.onAnnotationMove),
    onWindow('pointermove', drag.trackAlt),
    onWindow('keydown', drag.trackAlt),
    onWindow('keyup', drag.trackAlt),
  ];
  return () => {
    offTime();
    offSeek();
    offGlide();
    offLinked();
    for (const off of offs) off();
    fill.destroy();
    // why: the next engine starts without a preview, so the bubble must not keep room for one.
    noPreview();
    bubble.destroy();
    thumb?.destroy();
    hover.destroy();
    if (state.scrubbing) player.endScrub();
    drag.destroy();
    setPreviewTime(null);
    clearLinkedFocus('scrubber');
  };
}
