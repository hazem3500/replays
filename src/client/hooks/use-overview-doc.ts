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
  const [spec, setSpec] = useState<OverviewLayoutSpec | null>();
  const [failed, setFailed] = useState(false);
  const latest = useRef<OverviewLayoutSpec | null | undefined>(undefined);
  const accept = (value: unknown) => {
    const next = newer(latest.current, value);
    if (!next) return;
    latest.current = next;
    setSpec(next);
  };

  useEffect(() => {
    if (!replayId) return;
    let stopped = false;
    const path = `replays/${encodeURIComponent(replayId)}/overview`;
    const load = async () => {
      if (document.visibilityState !== 'visible') return;
      const reply = await call(path, { headers: { accept: 'application/json' } });
      if (stopped) return;
      if (reply.ok && reply.spec === null) {
        if (latest.current === undefined) setSpec(null);
        latest.current ??= null;
        setFailed(false);
        return;
      }
      const next = reply.ok ? newer(latest.current, reply.spec) : undefined;
      if (next) {
        latest.current = next;
        setSpec(next);
      }
      // why: a reply older than what is shown is fine; only a first read with nothing usable counts as a failure.
      setFailed(latest.current === undefined);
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
    if (reply.spec) accept(reply.spec);
    if (reply.ok) return { ok: true };
    return { ok: false, message: reply.error ?? 'Could not save. Try again.' };
  };

  return {
    spec,
    loading: Boolean(replayId) && spec === undefined && !failed,
    failed,
    patch: (block: string, set: Record<string, unknown>) =>
      send(`/blocks/${encodeURIComponent(block)}`, 'PATCH', { revision: latest.current?.revision ?? 0, by: 'human', set }),
    layout: (layout: OverviewLayoutSpec['layout'], shown: OverviewLayoutSpec) => {
      const base = latest.current ?? shown;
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
