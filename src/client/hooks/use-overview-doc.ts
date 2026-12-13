import { useEffect, useRef, useState } from 'react';

import { apiFetch } from '../api/request.ts';
import { assertOverviewLayout, type OverviewLayoutSpec } from '../../shared/overview.ts';
import { isRecord } from '../../shared/plugin-validation.ts';

const POLL_MS = 4000;

export type OverviewDocWrite = { ok: true } | { ok: false; message: string };

interface DocReply {
  ok: boolean;
  spec: unknown;
  error: string | undefined;
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** One call to the overview endpoint; a network or parse failure reads as an empty, not-ok reply. */
async function call(path: string, init?: RequestInit): Promise<DocReply> {
  try {
    const response = await apiFetch(path, init);
    const body: unknown = await response.json().catch(() => null);
    const fields = isRecord(body) ? body : {};
    return { ok: response.ok, spec: fields.spec, error: text(fields.message) ?? text(fields.error) };
  } catch {
    return { ok: false, spec: undefined, error: undefined };
  }
}

/**
 * The reply's spec when it is valid and strictly newer than the latest one known; otherwise undefined, so polling never
 * re-renders for nothing and a slow, older reply never replaces a newer write. With nothing known yet, any valid spec is new.
 */
function newer(current: OverviewLayoutSpec | null | undefined, value: unknown): OverviewLayoutSpec | undefined {
  try {
    assertOverviewLayout(value);
  } catch {
    return;
  }
  return current && (value.revision ?? 0) <= (current.revision ?? 0) ? undefined : value;
}

/** Whether the viewer was opened on `?overview=default`, which shows the layout's defaults and never touches the document. */
export const previewsDefaultOverview = () => new URLSearchParams(window.location.search).get('overview') === 'default';

/**
 * The replay's living overview (`/api/replays/<id>/overview`): read on open and every few seconds while the tab is
 * visible, so an agent's or another viewer's change lands without a reload. Writes send the revision they started from.
 * `loading` is true until the first read settles; `failed` means it settled without a usable document (a refused,
 * unreadable or unreachable reply) and a later poll may still recover it.
 */
export function useOverviewDoc(replayId: string | undefined) {
  // invariant: everything held here belongs to `owner`; a different replayId reads as nothing known yet, so one replay's
  // document is never shown for, or written to, another (a compare focus switch changes the id in place).
  const [held, setHeld] = useState<{ owner: string | undefined; spec: OverviewLayoutSpec | null | undefined; failed: boolean }>({
    owner: replayId,
    spec: undefined,
    failed: false,
  });
  const latest = useRef<{ owner: string | undefined; spec: OverviewLayoutSpec | null | undefined }>({ owner: replayId, spec: undefined });
  const known = () => (latest.current.owner === replayId ? latest.current.spec : undefined);
  const spec = held.owner === replayId ? held.spec : undefined;
  const failed = held.owner === replayId && held.failed;

  useEffect(() => {
    if (latest.current.owner !== replayId) latest.current = { owner: replayId, spec: undefined };
    setHeld((prev) => (prev.owner === replayId ? prev : { owner: replayId, spec: undefined, failed: false }));
    if (!replayId) return;
    let stopped = false;
    const path = `replays/${encodeURIComponent(replayId)}/overview`;
    const store = (next: OverviewLayoutSpec | null) => {
      latest.current = { owner: replayId, spec: next };
      setHeld((prev) => ({ owner: replayId, spec: next, failed: prev.owner === replayId && prev.failed }));
    };
    const load = async () => {
      if (document.visibilityState !== 'visible') return;
      const reply = await call(path, { headers: { accept: 'application/json' } });
      if (stopped) return;
      const before = latest.current.owner === replayId ? latest.current.spec : undefined;
      if (reply.ok && reply.spec === null) {
        if (before === undefined) store(null);
        setHeld((prev) => ({ ...prev, owner: replayId, failed: false }));
        return;
      }
      const next = reply.ok ? newer(before, reply.spec) : undefined;
      if (next) store(next);
      // why: a reply older than what is shown is fine; only a first read with nothing usable counts as a failure.
      const after = latest.current.owner === replayId ? latest.current.spec : undefined;
      setHeld((prev) => ({ ...prev, owner: replayId, failed: after === undefined }));
    };
    const refresh = () => {
      void load();
    };
    refresh();
    const timer = window.setInterval(refresh, POLL_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [replayId]);

  const send = async (path: string, method: string, payload: unknown): Promise<OverviewDocWrite> => {
    if (!replayId) return { ok: false, message: 'This recording cannot be edited.' };
    const reply = await call(`replays/${encodeURIComponent(replayId)}/overview${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    // why: focus may have moved to another recording while this write was in flight; its reply is no longer ours to show.
    if (latest.current.owner !== replayId)
      return reply.ok ? { ok: true } : { ok: false, message: reply.error ?? 'Could not save. Try again.' };
    const next = newer(known(), reply.spec);
    if (next) {
      latest.current = { owner: replayId, spec: next };
      setHeld((prev) => ({ owner: replayId, spec: next, failed: prev.owner === replayId && prev.failed }));
    }
    if (reply.ok) return { ok: true };
    return { ok: false, message: reply.error ?? 'Could not save. Try again.' };
  };

  return {
    spec,
    loading: Boolean(replayId) && spec === undefined && !failed,
    failed,
    patch: (block: string, set: Record<string, unknown>) =>
      send(`/blocks/${encodeURIComponent(block)}`, 'PATCH', { revision: known()?.revision ?? 0, by: 'human', set }),
    layout: (layout: OverviewLayoutSpec['layout'], shown: OverviewLayoutSpec) => {
      const base = known() ?? shown;
      return send('', 'PUT', { ...base, layout, revision: base.revision ?? 0 });
    },
    note: (at: number, words: string) => send('/notes', 'POST', { at, text: words, by: 'human' }),
  };
}

export type OverviewDoc = ReturnType<typeof useOverviewDoc>;

const unavailable = async (): Promise<OverviewDocWrite> => ({ ok: false, message: 'This recording cannot be edited.' });

/** The document of a recording that has none to read or write: a compared column that is not the focused one. */
export const IDLE_OVERVIEW_DOC: OverviewDoc = {
  spec: undefined,
  loading: false,
  failed: false,
  patch: unavailable,
  layout: unavailable,
  note: unavailable,
};
