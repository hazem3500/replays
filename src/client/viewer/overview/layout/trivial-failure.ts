import type { OverviewRequest } from '../resolve.ts';

const FAVICON = /\/favicon\.ico$/i;

function pathOf(url: string) {
  try {
    return new URL(url).pathname;
  } catch {
    return url.split('?')[0] ?? url;
  }
}

/**
 * A failure nobody reviewing the page cares about: the browser asking on its own for a favicon the site does not have.
 * It stays in the Network list; the Overview neither counts it nor sends anyone to look at it.
 */
export const isTrivialFailure = (request: Pick<OverviewRequest, 'url' | 'status'>) =>
  request.status === 404 && FAVICON.test(pathOf(request.url));
