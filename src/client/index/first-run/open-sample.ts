import { apiUrl } from '../../api/fetch.ts';
import { navigate } from '../../routing/navigate.ts';
import { replayHref } from '../../routing/links.ts';

/**
 * Adds the bundled demo replay to this library and opens it. why: an empty library has no sample on the server, so
 * the client carries one (loaded only when asked for) and uploads it like any other bundle.
 */
export async function openSampleReplay() {
  const { default: bundle } = await import('../../../../sample/demo-shop.json');
  const response = await fetch(apiUrl('replays'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(bundle),
  });
  // invariant: 409 means the sample is already here, which still opens it.
  if (!response.ok && response.status !== 409) throw new Error(`Sample upload failed (${response.status})`);
  navigate(replayHref(bundle.meta.id));
}
