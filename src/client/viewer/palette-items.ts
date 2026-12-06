import { formatClock, type ReplayBundle } from '../../shared/replay.ts';
import type { ReplayError } from '../issues.ts';
import type { PaletteItem, PaletteSection } from '../palette/store.ts';
import type { ViewerActions } from './context.ts';

export interface ViewerPaletteInput {
  bundle: Pick<ReplayBundle, 'steps' | 'network' | 'console'>;
  errors: readonly ReplayError[];
  actions: ViewerActions;
  /** Seeks the player and opens a request in the Network tab. */
  openRequest: (id: string, at: number) => void;
  /** Seeks the player and opens the Console tab. */
  openConsole: (at: number) => void;
  /** Starts the video download, when the page offers one. */
  download?: (() => void) | undefined;
}

/** A request's path without the origin, so rows stay short; full URLs stay searchable. */
function requestPath(url: string) {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

/** why: the error label says "failed" and names its kind; the row's detail already does, so the label keeps only the subject. */
export function errorText(error: Pick<ReplayError, 'kind' | 'label'>): { label: string; detail: string } {
  if (error.kind !== 'network') return { label: error.label.replace(/^Console error: /, ''), detail: 'Console error' };
  const request = /^(.*) failed \((.*)\)$/.exec(error.label);
  return request?.[1] && request[2]
    ? { label: request[1], detail: `Failed, ${request[2]}` }
    : { label: error.label, detail: 'Failed request' };
}

/**
 * The run viewer's palette rows: Jump to (steps, errors, requests, console lines) and Actions. Typing a status code
 * such as "404" finds the request and any console line that mentions it.
 */
export function viewerPaletteSections({
  bundle,
  errors,
  actions,
  openRequest,
  openConsole,
  download,
}: ViewerPaletteInput): PaletteSection[] {
  const steps: PaletteItem[] = bundle.steps.flatMap((step, index) =>
    step.folded
      ? []
      : [
          {
            id: `step-${index}`,
            label: step.label,
            detail: `Step ${index + 1}`,
            time: formatClock(step.at),
            keywords: 'step',
            run: () => actions.goToStep(index),
          },
        ],
  );
  const failures: PaletteItem[] = errors.map((error, index) => ({
    id: `error-${index}`,
    ...errorText(error),
    time: formatClock(error.at),
    keywords: 'error failure',
    run: () => actions.jumpToError(error),
  }));
  const requests: PaletteItem[] = bundle.network.map((entry) => ({
    id: `request-${entry.id}`,
    label: `${entry.method} ${requestPath(entry.url)}`,
    detail: entry.status ? `${entry.status} ${entry.statusText}`.trim() : 'No response',
    time: formatClock(entry.at),
    keywords: `request network ${entry.url}`,
    run: () => openRequest(entry.id, entry.at),
  }));
  const lines: PaletteItem[] = bundle.console.map((entry, index) => ({
    id: `console-${index}`,
    label: entry.message,
    detail: `Console ${entry.level}`,
    time: formatClock(entry.at),
    keywords: 'console log',
    run: () => openConsole(entry.at),
  }));
  const tools: PaletteItem[] = [
    ...(actions.goToCause ? [{ id: 'cause', label: 'Go to the cause', detail: 'C', run: actions.goToCause }] : []),
    { id: 'copy-link', label: 'Copy link to this moment', run: () => actions.copyLink() },
    ...(actions.copyBugReport ? [{ id: 'bug-report', label: 'Copy bug report', run: actions.copyBugReport }] : []),
    ...(download ? [{ id: 'download', label: 'Download video', run: download }] : []),
    { id: 'shortcuts', label: 'Show keyboard shortcuts', detail: '?', run: actions.openShortcuts },
  ];
  return [
    { title: 'Errors', items: failures },
    { title: 'Steps', items: steps },
    { title: 'Requests', items: requests },
    { title: 'Console', items: lines },
    { title: 'Actions', items: tools },
  ].filter((section) => section.items.length > 0);
}
