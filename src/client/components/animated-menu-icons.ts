import { SHARED_ICON_GESTURES } from '../../recorder/icon-gestures.ts';
import type { AnimatedIconDefinition } from './animated-icon-data.ts';

/** One-shot gestures retain the familiar lucide geometry and return to rest before the next menu action. */
export const MENU_ICONS = {
  plus: {
    ms: 240,
    motion: { kind: 'shift', rotate: 90, scale: 0.92 },
    parts: [
      { el: 'path', attrs: { d: 'M12 5v14' } },
      { el: 'path', attrs: { d: 'M5 12h14' } },
    ],
  },
  x: SHARED_ICON_GESTURES.x,
  scissors: {
    ms: 280,
    parts: [
      { el: 'circle', attrs: { cx: '6', cy: '6', r: '3' } },
      { el: 'path', attrs: { d: 'M8.12 8.12 12 12' } },
      { el: 'path', attrs: { d: 'M20 4 8.12 15.88' }, motion: { kind: 'shift', rotate: -10, origin: 'left bottom' } },
      { el: 'circle', attrs: { cx: '6', cy: '18', r: '3' } },
      { el: 'path', attrs: { d: 'M14.8 14.8 20 20' }, motion: { kind: 'shift', rotate: 10, origin: 'left top' } },
    ],
  },
  'map-pin': {
    ms: 280,
    motion: { kind: 'shift', y: -2 },
    parts: [
      { el: 'path', attrs: { d: 'M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0' } },
      { el: 'circle', attrs: { cx: '12', cy: '10', r: '3' } },
    ],
  },
  'zoom-in': {
    ms: 260,
    motion: { kind: 'shift', scale: 1.1 },
    parts: [
      { el: 'circle', attrs: { cx: '11', cy: '11', r: '8' } },
      { el: 'path', attrs: { d: 'm21 21-4.35-4.35' } },
      { el: 'path', attrs: { d: 'M11 8v6' } },
      { el: 'path', attrs: { d: 'M8 11h6' } },
    ],
  },
  gauge: {
    ms: 300,
    parts: [
      { el: 'path', attrs: { d: 'm12 14 4-4' }, motion: { kind: 'shift', rotate: -40, origin: 'left bottom' } },
      { el: 'path', attrs: { d: 'M3.34 19a10 10 0 1 1 17.32 0' } },
    ],
  },
  'fast-forward': {
    ms: 280,
    parts: [
      {
        el: 'path',
        attrs: { d: 'M12 6a2 2 0 0 1 3.414-1.414l6 6a2 2 0 0 1 0 2.828l-6 6A2 2 0 0 1 12 18z' },
        motion: { kind: 'shift', x: 2 },
      },
      {
        el: 'path',
        attrs: { d: 'M2 6a2 2 0 0 1 3.414-1.414l6 6a2 2 0 0 1 0 2.828l-6 6A2 2 0 0 1 2 18z' },
        motion: { kind: 'shift', x: 1.5, delay: 40 },
      },
    ],
  },
  'eye-off': {
    ms: 300,
    parts: [
      { el: 'path', attrs: { d: 'M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49' } },
      { el: 'path', attrs: { d: 'M14.084 14.158a3 3 0 0 1-4.242-4.242' } },
      { el: 'path', attrs: { d: 'M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143' } },
      { el: 'path', attrs: { d: 'm2 2 20 20' }, motion: { kind: 'draw' } },
    ],
  },
  'columns-2': {
    ms: 260,
    parts: [
      { el: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '2' } },
      { el: 'path', attrs: { d: 'M12 3v18' }, motion: { kind: 'shift', x: 2 } },
    ],
  },
  'panels-top-left': {
    ms: 260,
    parts: [
      { el: 'rect', attrs: { width: '18', height: '18', x: '3', y: '3', rx: '2' } },
      { el: 'path', attrs: { d: 'M3 9h18' }, motion: { kind: 'shift', y: 1.5 } },
      { el: 'path', attrs: { d: 'M9 21V9' }, motion: { kind: 'shift', x: 1.5, delay: 40 } },
    ],
  },
  'trash-2': {
    ms: 280,
    parts: [
      { el: 'path', attrs: { d: 'M3 6h18' }, motion: { kind: 'shift', y: -1.5, rotate: -6 } },
      { el: 'path', attrs: { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6' } },
      { el: 'path', attrs: { d: 'M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2' }, motion: { kind: 'shift', y: -1.5, rotate: -6 } },
      { el: 'path', attrs: { d: 'M10 11v6' } },
      { el: 'path', attrs: { d: 'M14 11v6' } },
    ],
  },
  puzzle: {
    ms: 280,
    motion: { kind: 'shift', rotate: -6, scale: 0.94 },
    parts: [
      {
        el: 'path',
        attrs: {
          d: 'M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.684 1.683a2.414 2.414 0 0 1 0 3.414l-1.503 1.503a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.015 3.014 1 1 0 0 1 .474 1.68l-1.683 1.684a2.414 2.414 0 0 1-3.414 0l-1.684-1.684a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.014 1 1 0 0 0 .474-1.68l-1.684-1.684a2.414 2.414 0 0 1 0-3.414l1.684-1.684a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.014 1 1 0 0 1-.474-1.68l1.684-1.684a2.414 2.414 0 0 1 3.414 0z',
        },
      },
    ],
  },
} satisfies Record<string, AnimatedIconDefinition>;
