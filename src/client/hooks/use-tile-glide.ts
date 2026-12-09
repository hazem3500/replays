import { type RefObject, useLayoutEffect, useRef } from 'react';

import type { Placement, Rect } from '../compare/layout.ts';
import { glideFrom, LAYOUT_EASE, LAYOUT_MS, sameRect } from '../compare/motion.ts';

type Resting = { box: Rect; radius: number; page: Rect | undefined };

/** The recorded page inside a tile, in the tile's own pixels, as the player last fitted it (undefined until it has). */
function pageIn(node: HTMLElement): Rect | undefined {
  const picture = node.querySelector<HTMLElement>('.ct-picture');
  if (!picture) return undefined;
  const read = (name: string) => Number.parseFloat(picture.style.getPropertyValue(name));
  const page = {
    x: picture.offsetLeft + read('--frame-x'),
    y: picture.offsetTop + read('--frame-y'),
    width: read('--frame-w'),
    height: read('--frame-h'),
  };
  return Object.values(page).every(Number.isFinite) && page.width > 0 ? page : undefined;
}

const inStage = (local: Rect | undefined, box: Rect): Rect | undefined =>
  local && { x: box.x + local.x, y: box.y + local.y, width: local.width, height: local.height };

/** What a running glide shows right now, in stage pixels: the frame and the page, so a new glide carries on from there. */
function shownNow(node: HTMLElement, resting: Resting) {
  const style = getComputedStyle(node);
  const m = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform);
  const clip = /inset\(([-\d.e]+)(?:px)?\s+([-\d.e]+)(?:px)?\s+([-\d.e]+)(?:px)?\s+([-\d.e]+)/.exec(style.clipPath);
  const [top = 0, right = 0, bottom = 0, left = 0] = clip ? clip.slice(1, 5).map(Number) : [];
  const { box, page } = resting;
  const map = (local: Rect): Rect => ({
    x: box.x + m.e + m.a * local.x,
    y: box.y + m.f + m.a * local.y,
    width: m.a * local.width,
    height: m.a * local.height,
  });
  return {
    frame: map({ x: left, y: top, width: box.width - left - right, height: box.height - top - bottom }),
    page: page && map(page),
  };
}

/**
 * Glides a tile from its last box to its new one with transform and clip-path only: the recorded page inside is scaled
 * by one factor and never stretched, and the layout itself never animates. `animate` false (first paint, a window
 * resize, reduced motion, a hidden tile) puts the tile there at once. A new placement mid-glide carries on from where
 * the tile is.
 */
export function useTileGlide(node: RefObject<HTMLElement | null>, placement: Placement | undefined, animate: boolean) {
  const last = useRef<Resting | undefined>(undefined);
  const running = useRef<Animation | undefined>(undefined);
  const shown = placement && placement.role !== 'hidden';
  const role = shown ? placement.role : undefined;
  const x = shown ? placement.x : 0;
  const y = shown ? placement.y : 0;
  const width = shown ? placement.width : 0;
  const height = shown ? placement.height : 0;

  useLayoutEffect(() => {
    const element = node.current;
    const previous = last.current;
    if (!element || !role) {
      running.current?.cancel();
      last.current = undefined;
      return;
    }
    const box: Rect = { x, y, width, height };
    const radius = role === 'single' ? 0 : 10;
    // why: the player fitted its page to this box in a child layout effect, which has already run.
    const resting: Resting = { box, radius, page: pageIn(element) };
    last.current = resting;
    if (!previous || sameRect(previous.box, box)) return;
    const from =
      running.current?.playState === 'running'
        ? shownNow(element, previous)
        : { frame: previous.box, page: inStage(previous.page, previous.box) };
    running.current?.cancel();
    if (!animate) return;
    const toPage = inStage(resting.page, box);
    const start = glideFrom(from.frame, box, from.page && toPage ? { from: from.page, to: toPage } : undefined);
    const clip = (top: number, right: number, bottom: number, left: number) =>
      `inset(${top}px ${right}px ${bottom}px ${left}px round ${radius}px)`;
    running.current = element.animate(
      [
        {
          transform: `translate(${start.x}px, ${start.y}px) scale(${start.scale})`,
          clipPath: clip(start.top, start.right, start.bottom, start.left),
        },
        { transform: 'translate(0px, 0px) scale(1)', clipPath: clip(0, 0, 0, 0) },
      ],
      { duration: LAYOUT_MS, easing: LAYOUT_EASE },
    );
  }, [node, role, x, y, width, height, animate]);

  useLayoutEffect(() => () => running.current?.cancel(), []);
}
