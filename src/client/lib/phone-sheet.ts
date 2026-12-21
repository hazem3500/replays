/** The three heights the phone panel rests at; `folded` is its handle and tab row alone. */
export type SheetStop = 'folded' | 'default' | 'raised';

export const SHEET_ORDER: readonly SheetStop[] = ['folded', 'default', 'raised'];

export interface SheetStops {
  folded: number;
  default: number;
  raised: number;
}

/** The player's height cap at rest, as a share of the screen. invariant: matches `--stage-cap` in styles.css. */
export const DEFAULT_STAGE_SHARE = 0.45;
export const RAISED_STAGE_SHARE = 0.16;
export const RAISED_STAGE_MIN = 96;

/** How far ahead a release is projected, in seconds: a flick lands where it was headed. */
const PROJECTION = 0.2;
/** A release faster than this (px/s) always moves at least one stop in its direction. */
const FLICK = 600;
/** Past the ends the sheet follows the finger at this fraction. */
const RESISTANCE = 0.3;

/** Only a portrait recording can use the extra stage height on a phone. Compare has its own stage. */
export function canFoldPanel(mobile: boolean, compare: boolean, ratio: number) {
  return !mobile || compare || ratio < 1;
}

/** The height of a stage that fills `width` at `ratio` (width / height), capped at `cap`. */
export function stageHeight(width: number, ratio: number, cap: number) {
  return Math.min(cap, width / ratio);
}

/** The cap in px at rest for a stop, from the screen height. */
export function stageCap(raised: boolean, screen: number) {
  return raised ? Math.max(RAISED_STAGE_MIN, screen * RAISED_STAGE_SHARE) : screen * DEFAULT_STAGE_SHARE;
}

/**
 * The panel's height at each stop. `chrome` is everything in the player column except the stage (the transport),
 * `available` the space under the top bar; the panel takes whatever the stage leaves.
 */
export function sheetStops(input: {
  available: number;
  chrome: number;
  handle: number;
  width: number;
  ratio: number;
  screen: number;
}): SheetStops {
  const rest = (raised: boolean) => {
    const stage = stageHeight(input.width, input.ratio, stageCap(raised, input.screen));
    return Math.max(input.handle, Math.round(input.available - input.chrome - stage));
  };
  const open = rest(false);
  // why: a wide recording already fills the phone width. Folding would only add empty space above and below it.
  return { folded: input.ratio >= 1 ? open : input.handle, default: open, raised: Math.max(rest(true), open) };
}

/** Beyond the ends the sheet gives way slowly instead of stopping dead. */
export function withResistance(height: number, stops: SheetStops) {
  if (height > stops.raised) return stops.raised + (height - stops.raised) * RESISTANCE;
  if (height < stops.folded) return stops.folded === stops.default ? stops.default : stops.folded - (stops.folded - height) * RESISTANCE;
  return height;
}

/** The stop a release settles on; `velocity` is the height's rate of change in px/s (positive grows the sheet). */
export function nearestStop(height: number, velocity: number, stops: SheetStops): SheetStop {
  const projected = height + velocity * PROJECTION;
  let best: SheetStop = 'default';
  for (const stop of SHEET_ORDER) if (Math.abs(stops[stop] - projected) < Math.abs(stops[best] - projected)) best = stop;
  if (Math.abs(velocity) < FLICK) return best;
  const up = velocity > 0;
  const ahead = up
    ? SHEET_ORDER.find((stop) => stops[stop] > height + 1)
    : SHEET_ORDER.toReversed().find((stop) => stops[stop] < height - 1);
  if (!ahead) return best;
  const ia = SHEET_ORDER.indexOf(best);
  const ib = SHEET_ORDER.indexOf(ahead);
  return SHEET_ORDER[up ? Math.max(ia, ib) : Math.min(ia, ib)] ?? best;
}

/** The next stop up or down, or the same one at an end. */
export function stepStop(stop: SheetStop, direction: 1 | -1): SheetStop {
  const next = SHEET_ORDER.indexOf(stop) + direction;
  return SHEET_ORDER[Math.max(0, Math.min(2, next))] ?? stop;
}
