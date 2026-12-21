import { formatClock } from '../../../shared/replay.ts';
import { bubbleLabel, clampCentre } from '../scrubber-marks.ts';

/** The bubble's widest (scrubber.css) less its padding, time and separator, over a 12 px character. */
const lineChars = (span: number) => Math.max(12, Math.floor((Math.min(420, span) - 80) / 7));

/** Share of the remaining distance the bubble covers per 60 Hz frame: settles in ~60 ms, never overshoots. */
const FOLLOW = 0.55;

export interface BubbleElements {
  anchor: HTMLElement;
  bubble: HTMLElement;
  time: HTMLElement;
  label: HTMLElement;
}

export type BubbleKind = 'time' | 'step' | 'error' | 'slow' | 'highlight';

/**
 * The scrubber's one bubble: writes its time and label only when they change (so it measures rarely), and eases its
 * centre towards the pointer while it is showing. Positions are track px; `inset` is the bars' offset in the strip.
 */
export function createBubble(elements: BubbleElements, inset: number, span: number, reducedMotion: MediaQueryList) {
  const { anchor, bubble, time: timeEl, label: labelEl } = elements;
  const dpr = window.devicePixelRatio || 1;
  const snap = (value: number) => Math.round(value * dpr) / dpr;
  let shown = false;
  let text = '';
  let label = '';
  let kind = '';
  let size = 0;
  let x = 0;
  let target = 0;
  let frame = 0;
  let last = 0;
  const place = (centre: number) => {
    const left = clampCentre(centre + inset, size, span) - size / 2;
    anchor.style.transform = `translate3d(${snap(left)}px, 0, 0)`;
  };
  const follow = (now: number) => {
    const elapsed = Math.min(64, now - last);
    last = now;
    x += (target - x) * (1 - (1 - FOLLOW) ** (elapsed / (1000 / 60)));
    if (Math.abs(target - x) < 0.25) {
      x = target;
      frame = 0;
    } else {
      frame = requestAnimationFrame(follow);
    }
    place(x);
  };
  return {
    get shown() {
      return shown;
    },
    write: (time: number, nextLabel: string, nextKind: BubbleKind) => {
      const nextText = formatClock(time);
      let measure = size === 0;
      if (nextText !== text) {
        // why: tabular figures, so the width only changes with the number of characters.
        measure ||= nextText.length !== text.length;
        timeEl.textContent = nextText;
        text = nextText;
      }
      if (nextLabel !== label) {
        labelEl.textContent = nextKind === 'error' || nextKind === 'slow' ? bubbleLabel(nextLabel, lineChars(span)) : nextLabel;
        label = nextLabel;
        measure = true;
      }
      if (nextKind !== kind) bubble.dataset.kind = nextKind;
      kind = nextKind;
      if (measure) size = anchor.offsetWidth;
    },
    // why: the thumbnail appearing changes the bubble's width without a `write`.
    remeasure: () => {
      size = anchor.offsetWidth;
      place(x);
    },
    // why: eased while the bubble is already showing, at once otherwise.
    show: (next: number, instant = false) => {
      target = next;
      if (!shown || instant || reducedMotion.matches) {
        cancelAnimationFrame(frame);
        frame = 0;
        x = next;
        place(x);
      } else if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(follow);
      }
      if (!shown) bubble.dataset.visible = 'true';
      shown = true;
    },
    hide: () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (!shown) return;
      bubble.dataset.visible = 'false';
      shown = false;
    },
    destroy: () => cancelAnimationFrame(frame),
  };
}

export type Bubble = ReturnType<typeof createBubble>;
