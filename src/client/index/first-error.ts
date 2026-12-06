import type { ReplayFirstError } from '../../shared/replay.ts';

const REQUEST = /^([A-Z]+) (\S+) (\S+)$/;

/**
 * The first error as a row leads with it: a failed request's status first, then the method and path without the
 * origin ("404 · GET /api/coupons/SPRING10"), so the meaning survives a narrow row's ellipsis. Console messages as logged.
 */
export function errorHeadline(error: ReplayFirstError) {
  const match = error.kind === 'request' ? REQUEST.exec(error.message) : null;
  if (!match) return error.message;
  const [, method, url = '', status] = match;
  return `${status} · ${method} ${pathOf(url)}`;
}

function pathOf(url: string) {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}
