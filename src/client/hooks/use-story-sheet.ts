import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { SHEET_QUERY, useMediaQuery } from '../media.ts';

export type SheetDetent = 'peek' | 'half' | 'full';

const PEEK = 132;
const HALF = 0.5;
const FULL = 0.92;
/** Pixels of vertical travel before a press on the tab row becomes a drag (a shorter one stays a tap). */
const SLOP = 6;
/** How far past the first or last detent the sheet follows the finger, as a share of the overshoot. */
const RUBBER = 0.35;
/** A release faster than this (px/ms) moves at least one detent, whatever the distance. */
const FLICK = 0.4;
/** How far ahead (ms) a release's velocity is projected before the nearest detent is picked. */
const PROJECT_MS = 180;
const SETTLE = { duration: 280, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' } as const;

function heights(shell: HTMLElement): Record<SheetDetent, number> {
  const height = shell.clientHeight;
  return { peek: PEEK, half: Math.round(height * HALF), full: Math.round(height * FULL) };
}

function reduced() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The detent a release lands on: the projected height's nearest, nudged one step by a flick. */
export function pickDetent(sizes: Record<SheetDetent, number>, height: number, velocity: number): SheetDetent {
  const order: SheetDetent[] = ['peek', 'half', 'full'];
  const projected = height + velocity * PROJECT_MS;
  let index = 0;
  for (const [at, detent] of order.entries())
    if (Math.abs(sizes[detent] - projected) < Math.abs(sizes[order[index] ?? 'peek'] - projected)) index = at;
  const from = order.findIndex((detent, at) => at === order.length - 1 || height < (sizes[detent] + sizes[order[at + 1] ?? detent]) / 2);
  if (Math.abs(velocity) > FLICK && index === from) index = Math.min(order.length - 1, Math.max(0, from + Math.sign(velocity)));
  return order[index] ?? 'peek';
}

function rubber(height: number, min: number, max: number) {
  if (height < min) return min - (min - height) * RUBBER;
  if (height > max) return max + (height - max) * RUBBER;
  return height;
}

/** Glides the sheet from the height it showed to the one it now lays out, inside a box tall enough for both. */
function glide(sheet: HTMLElement, from: number) {
  const node = sheet;
  const to = node.offsetHeight;
  if (from === to || reduced()) return;
  const box = Math.max(from, to);
  node.style.height = `${box}px`;
  const motion = node.animate({ translate: [`0 ${box - from}px`, `0 ${box - to}px`] }, SETTLE);
  const done = () => node.style.removeProperty('height');
  motion.addEventListener('finish', done, { once: true });
  motion.addEventListener('cancel', done, { once: true });
}

function release(samples: readonly { t: number; h: number }[], fallback: number) {
  const first = samples[0];
  const last = samples.at(-1);
  const velocity = first && last && last.t > first.t ? (last.h - first.h) / (last.t - first.t) : 0;
  return { height: last?.h ?? fallback, velocity };
}

/**
 * The phone story sheet: drag the grabber or the tab row and the sheet tracks the finger, then settles on peek, half
 * or 92% with the release's velocity. Peek is the folded panel; half and full are the open one (`full` is its own
 * flag, kept for the next opening). Any other fold change (a tab tap, the fold button) glides between the same heights.
 */
export function useStorySheet(
  sheet: RefObject<HTMLElement | null>,
  handles: RefObject<HTMLElement | null>,
  fold: { collapsed: boolean; onCollapsedChange: (collapsed: boolean) => void } | undefined,
  enabled: boolean,
) {
  const active = useMediaQuery(SHEET_QUERY) && enabled && fold !== undefined;
  const [tall, setTall] = useState(false);
  const collapsed = fold?.collapsed ?? false;
  const full = tall && !collapsed;
  const detent: SheetDetent = collapsed ? 'peek' : full ? 'full' : 'half';
  const shown = useRef({ detent, height: 0 });
  const latest = useRef({ fold, full });

  useLayoutEffect(() => {
    latest.current = { fold, full };
  });

  // why: every detent change (a release, a tab tap, the fold button) glides from the height the sheet last showed.
  useLayoutEffect(() => {
    const node = sheet.current;
    if (!active || !node) return;
    if (shown.current.height && shown.current.detent !== detent) glide(node, shown.current.height);
    shown.current = { detent, height: node.offsetHeight };
  }, [active, detent, sheet]);

  useEffect(() => {
    const zone = handles.current;
    const node = sheet.current;
    const shell = node?.parentElement;
    if (!active || !zone || !node || !shell) return;
    let start: { y: number; x: number; height: number; id: number } | undefined;
    let dragging = false;
    let samples: { t: number; h: number }[] = [];
    let box = 0;
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return;
      for (const motion of node.getAnimations()) motion.finish();
      start = { y: event.clientY, x: event.clientX, height: node.offsetHeight, id: event.pointerId };
      samples = [];
      dragging = false;
    };
    const move = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return;
      const dy = event.clientY - start.y;
      if (!dragging) {
        if (Math.abs(dy) < SLOP || Math.abs(dy) < Math.abs(event.clientX - start.x)) return;
        dragging = true;
        zone.setPointerCapture(event.pointerId);
        box = heights(shell).full;
        node.style.height = `${box}px`;
        node.setAttribute('data-dragging', '');
      }
      const sizes = heights(shell);
      const height = rubber(start.height - dy, sizes.peek, sizes.full);
      node.style.translate = `0 ${box - height}px`;
      samples.push({ t: event.timeStamp, h: height });
      samples = samples.filter((sample) => event.timeStamp - sample.t < 80);
    };
    const up = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return;
      const wasDragging = dragging;
      start = undefined;
      dragging = false;
      if (!wasDragging) return;
      node.removeAttribute('data-dragging');
      const { height, velocity } = release(samples, node.offsetHeight);
      const landing = pickDetent(heights(shell), height, velocity);
      // why: the press became a drag, so the click that follows must not also pick a tab or fold the panel.
      zone.addEventListener('click', (click) => click.stopPropagation(), { capture: true, once: true });
      node.style.removeProperty('translate');
      node.style.removeProperty('height');
      shown.current = { detent: shown.current.detent, height };
      const now = latest.current;
      const changed = (landing === 'peek') !== Boolean(now.fold?.collapsed) || (landing === 'full') !== now.full;
      if (landing !== 'peek') setTall(landing === 'full');
      if ((landing === 'peek') !== Boolean(now.fold?.collapsed)) now.fold?.onCollapsedChange(landing === 'peek');
      if (!changed) glide(node, height);
    };
    zone.addEventListener('pointerdown', down);
    zone.addEventListener('pointermove', move);
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', up);
    return () => {
      zone.removeEventListener('pointerdown', down);
      zone.removeEventListener('pointermove', move);
      zone.removeEventListener('pointerup', up);
      zone.removeEventListener('pointercancel', up);
    };
  }, [active, handles, sheet]);

  /** The grabber's tap: peek opens (to the last open height), half grows to full, full comes back to half. */
  const step = () => {
    if (collapsed) fold?.onCollapsedChange(false);
    else setTall(!full);
  };

  return { active, full, step };
}
