import type { ReplayTimelineSummary } from '../shared/replay.ts';
import { apiUrl } from './api/fetch.ts';

/**
 * What the page opening the replay already knows (the index writes it before navigating; see OPEN_HINT_KEY):
 * the title, the recording's viewport and step count.
 */
export const OPEN_HINT_KEY = 'replays-open-hint';
export interface OpenHint {
  id: string;
  title?: string;
  viewport?: { width: number; height: number };
  steps?: number;
  /** The recording has an error, so the story column saves room for its failing beat. */
  failed?: boolean;
  /** The row's step times and error marks: the loading scrubber draws them where the loaded one will. */
  timeline?: ReplayTimelineSummary & { duration: number };
  /** A source chip (a linked pull request or ticket) shows beside the title. */
  source?: boolean;
  /** The card's poster, or its opening still when loaded: the frame shows it while loading (transitions/open-hint.ts). */
  poster?: string;
  /** `poster` is the opening still (the replay's first paint), not the list poster. */
  still?: boolean;
  /** A suite card's run count, and how many of those runs have a recording (the tiles its Grid compares). */
  runs?: number;
  recordings?: number;
}

/** The opening still's format version (src/server/posters.ts); bumping it refetches every cached still. */
export const OPEN_STILL_VERSION = 2;

/** A replay's opening still by id: what the player paints first, for loads that no card's poster describes. */
export function openStillUrl(id: string) {
  return apiUrl(`replays/${encodeURIComponent(id)}/open?v=${OPEN_STILL_VERSION}`);
}

function isOpenHint(value: unknown): value is OpenHint {
  return typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string';
}

export function readHint(): OpenHint | undefined {
  try {
    const raw = sessionStorage.getItem(OPEN_HINT_KEY);
    if (!raw) return undefined;
    const hint: unknown = JSON.parse(raw);
    return isOpenHint(hint) && location.pathname.includes(`/${encodeURIComponent(hint.id)}`) ? hint : undefined;
  } catch {
    return undefined;
  }
}
