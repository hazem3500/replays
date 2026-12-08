import { PRODUCT_SLUG } from '../../shared/brand.ts';
import { apiUrl } from '../api/fetch.ts';

/** Uploads a bundle to this library; resolves with the HTTP status so callers can treat 409 as "already here". */
export async function postReplayBundle(bundle: object): Promise<{ ok: boolean; status: number }> {
  const response = await fetch(apiUrl(PRODUCT_SLUG), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(bundle),
  });
  return { ok: response.ok, status: response.status };
}
