import { applyOverviewWrite, type OverviewWriteRequest, type OverviewWriteResult } from '../../shared/overview-doc.ts';
import { assertOverviewV2, type OverviewSpecV2 } from '../../shared/overview-v2.ts';
import { ObjectExistsError, type ObjectStorage, PreconditionFailedError, readJson } from '../storage/index.ts';
import { overviewKey } from './keys.ts';

const JSON_TYPE = 'application/json; charset=utf-8';

/** invariant: an invalid sidecar reads as absent, so the run's or the default overview shows instead of an error. */
export async function readOverviewDoc(storage: ObjectStorage, id: string) {
  const info = await storage.stat(overviewKey(id));
  if (!info) return { doc: undefined, version: undefined };
  const parsed: unknown = await readJson(storage, overviewKey(id)).catch(() => null);
  try {
    assertOverviewV2(parsed, 'overview.json');
    return { doc: parsed as OverviewSpecV2, version: info.version };
  } catch {
    return { doc: undefined, version: info.version };
  }
}

/**
 * Applies one write and stores it, generation-checked against what was read: if another writer saved in between, the
 * write is re-applied on top of theirs once, so `ifRev` conflicts reach the caller and blind appends still land.
 */
export async function writeOverviewDoc(storage: ObjectStorage, id: string, request: OverviewWriteRequest): Promise<OverviewWriteResult> {
  for (let attempt = 0; ; attempt++) {
    const { doc, version } = await readOverviewDoc(storage, id);
    const result = applyOverviewWrite(doc, request);
    if (!result.ok) return result;
    try {
      await storage.write(overviewKey(id), `${JSON.stringify(result.doc)}\n`, {
        contentType: JSON_TYPE,
        ...(version === undefined ? { createOnly: true } : { ifVersion: version }),
      });
      return result;
    } catch (error) {
      if (attempt > 0 || !(error instanceof PreconditionFailedError || error instanceof ObjectExistsError)) throw error;
    }
  }
}
