import type { UploadResult } from './bundle-io.ts';
import type { Terminal } from './terminal.ts';

/** The upload as a JSON line's fields: the id, the viewer link and, for a replay with videos, whether each arrived. */
export function uploadFields(result: UploadResult) {
  return {
    id: result.id,
    url: result.url,
    ...(result.video ? { video: result.video } : {}),
    ...(result.videos ? { videos: result.videos } : {}),
  };
}

/** `✓ Replay uploaded`, plus `✗ video skipped: <reason>` for each video that did not arrive, and the clickable viewer link. */
export function uploadSummary(out: Terminal, result: UploadResult) {
  const skipped = [
    ...(result.video && !result.video.uploaded ? [`video skipped: ${result.video.error ?? 'unknown error'}`] : []),
    ...(result.videos ?? [])
      .filter((track) => !track.uploaded)
      .map((track) => `${track.id} video skipped: ${track.error ?? 'unknown error'}`),
  ];
  const status = [out.ok('Replay uploaded'), ...skipped.map((line) => out.failed(line))].join(' · ');
  return `${status}\n\n${out.keyValue([['Replay', out.link(result.url)]])}`;
}
