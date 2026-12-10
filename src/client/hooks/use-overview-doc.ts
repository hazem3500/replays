import { useEffect, useRef, useState } from 'react';

import { apiUrl } from '../api/fetch.ts';
import { assertOverviewLayout, type OverviewLayoutSpec } from '../../shared/overview.ts';

const POLL_MS = 4000;

export type OverviewDocWrite = { ok: true } | { ok: false; message: string };

/**
 * The replay's living overview (`/api/replays/<id>/overview`): read on open and every few seconds while the tab is
 * visible, so an agent's or another viewer's change lands without a reload. Writes send the revision they started from.
 */
export function useOverviewDoc(replayId: string | undefined) {
  const [spec, setSpec] = useState<OverviewLayoutSpec | null | undefined>(undefined);
  const latest = useRef<OverviewLayoutSpec | null | undefined>(undefined);
  const accept = (value: unknown) => {
    try {
      assertOverviewLayout(value);
    } catch {
      return;
    }
    // why: polling must not re-render the page when nothing changed.
    if (latest.current && latest.current.revision === value.revision) return;
    latest.current = value;
    setSpec(value);
  };

  useEffect(() => {
    if (!replayId) return;
    let stopped = false;
    const url = apiUrl(`replays/${encodeURIComponent(replayId)}/overview`);
    const load = async () => {
      if (document.visibilityState !== 'visible') return;
      const response = await fetch(url, { headers: { accept: 'application/json' } }).catch(() => undefined);
      if (stopped || !response?.ok) return;
      const body = (await response.json().catch(() => undefined)) as { spec?: unknown } | undefined;
      if (stopped) return;
      if (body?.spec === null) {
        if (latest.current === undefined) setSpec(null);
        latest.current = latest.current ?? null;
        return;
      }
      accept(body?.spec);
    };
    void load();
    const timer = window.setInterval(load, POLL_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [replayId]);

  const send = async (path: string, method: string, payload: unknown): Promise<OverviewDocWrite> => {
    if (!replayId) return { ok: false, message: 'This recording cannot be edited.' };
    const response = await fetch(apiUrl(`replays/${encodeURIComponent(replayId)}/overview${path}`), {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => undefined);
    const body = (await response?.json().catch(() => undefined)) as { spec?: unknown; error?: string; message?: string } | undefined;
    if (body?.spec) accept(body.spec);
    if (response?.ok) return { ok: true };
    return { ok: false, message: body?.message ?? body?.error ?? 'Could not save. Try again.' };
  };

  return {
    spec,
    patch: (block: string, set: Record<string, unknown>) =>
      send(`/blocks/${encodeURIComponent(block)}`, 'PATCH', { revision: latest.current?.revision ?? 0, by: 'human', set }),
    layout: (layout: OverviewLayoutSpec['layout'], shown: OverviewLayoutSpec) => {
      const base = latest.current ?? shown;
      return send('', 'PUT', { ...base, layout, revision: base.revision ?? 0 });
    },
    note: (at: number, text: string) => send('/notes', 'POST', { at, text, by: 'human' }),
  };
}
