import type { ReplayContext, ReplaySourceInput } from '../../shared/context.ts';
import { isVideoReplay, REPLAY_FORMAT_VERSION, type ReplayBundle } from '../../shared/replay.ts';
import { publicPath } from '../base-path.ts';
import { readJsonUpload } from '../http/body.ts';
import { json, REVALIDATE } from '../http/respond.ts';
import { defineRoute, type RouteContext } from '../http/route.ts';
import { classifyError, HttpError } from '../http/errors.ts';
import { assertUploadBundle, assertUploadEnvelope } from '../upload-validation.ts';
import { applyContextAdapters, runAfterUpload, runBeforeUpload, runPrepareUpload } from '../plugin-runtime.ts';
import { isStaffUpload } from '../privacy-config.ts';
import { importRoute } from './import.ts';
import type { ApiServices } from './services.ts';
import { acceptUpload, replayReceipt, requestListMedia, resolveContext, uploadAttributes } from './upload-checks.ts';
import { enforceRateLimit, normalizeUpload, uploadLimit, uploadReceipt } from './upload-endpoints.ts';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The raw upload with the context adapters applied; anything that is not an object is returned as-is, for validation to refuse. */
async function applyAdapters(services: ApiServices, replay: unknown, { identity, hooks }: RouteContext): Promise<unknown> {
  if (!isRecord(replay)) return replay;
  const raw = isContextShape(replay.context) ? replay.context : undefined;
  const adapted = await applyContextAdapters(services.registry, raw, { kind: 'replay', identity, ...hooks });
  return adapted ? { ...replay, context: adapted } : replay;
}

/** The upload with its context's source references resolved into links. */
function resolveSources(services: ApiServices, replay: unknown): unknown {
  const context = isRecord(replay) ? replay.context : undefined;
  if (!isRecord(replay) || !isRecord(context) || !Array.isArray(context.sources)) return replay;
  const sources = context.sources.map((source: unknown, index) => resolveSource(services, source, index));
  return { ...replay, context: { ...context, sources } };
}

/** An object where a context belongs: what the adapters receive, before validation checks its fields. */
const isContextShape = (value: unknown): value is ReplayContext => isRecord(value);

/** A source as uploaded: `resolve()` checks its fields and throws the client's message for anything malformed. */
const isSourceShape = (value: unknown): value is ReplaySourceInput => isRecord(value);

function resolveSource(services: ApiServices, source: unknown, index: number) {
  const name = `replay.context.sources[${index}]`;
  if (!isSourceShape(source)) throw new HttpError(400, `${name} must be an object`);
  return services.deployment.sources.resolve(source, name);
}

/** A normalized bundle checked like an upload again: sources resolved, the stored schema, the context schema. */
function revalidate(services: ApiServices, bundle: unknown): ReplayBundle {
  const resolved = resolveSources(services, bundle);
  assertUploadBundle(resolved);
  resolveContext(resolved, services.deployment);
  return resolved;
}

/**
 * A rejected upload (4xx) says which bundle format this server reads, in `x-replays-format`, so a CLI that writes another
 * format can tell the person which side is behind instead of showing a bare validation message.
 */
function withFormatHeader<Args extends unknown[], Result>(handler: (...args: Args) => Promise<Result>) {
  return async (...args: Args) => {
    try {
      return await handler(...args);
    } catch (error) {
      const { status, message } = classifyError(error);
      if (status !== 400 && status !== 422) throw error;
      const headers = error instanceof HttpError ? error.headers : {};
      throw new HttpError(status, message, { cause: error, headers: { ...headers, 'x-replays-format': String(REPLAY_FORMAT_VERSION) } });
    }
  };
}

/** `POST /api/replays` and the plugins' aliases: hooks, the privacy pass and validation, then the store. */
function uploadHandler(services: ApiServices) {
  const { deployment, registry } = services;
  const store = deployment.store;
  return async (context: RouteContext) => {
    const { request, path, base, identity: user, trace, hooks } = context;
    const endpoint = registry.uploadEndpoints.get(path)?.value;
    const endpointContext = { identity: user, ...hooks, path };
    await enforceRateLimit(endpoint, endpointContext);
    const body = await readJsonUpload(request, await uploadLimit(endpoint, endpointContext), trace);
    const prepared = endpoint?.prepare ? await endpoint.prepare({ body, identity: user, ...hooks }) : body;
    assertUploadEnvelope(prepared);
    const hooked = await runPrepareUpload(registry, prepared, user, hooks);
    assertUploadEnvelope(hooked);
    const adapted = await applyAdapters(services, hooked, context);
    assertUploadEnvelope(adapted);
    // invariant: references resolve into links before validation; the stored shape always has a link.
    const replay = resolveSources(services, adapted);
    assertUploadBundle(replay);
    resolveContext(replay, deployment);
    const normalization = await normalizeUpload(registry, endpoint, replay, endpointContext);
    const normalized = normalization.changed ? revalidate(services, normalization.bundle) : replay;
    const staff = isStaffUpload({ path, endpoint, authName: deployment.auth.name, identity: user });
    // invariant: stored data never depends on the uploader or a normalization hook having sanitized it.
    const sanitized = services.sanitize(normalized, { staff });
    const bundle = acceptUpload(await runBeforeUpload(registry, sanitized, user, hooks), store.profiles, registry);
    trace(uploadAttributes(bundle));
    const receipt = (stored: typeof bundle) =>
      uploadReceipt(
        endpoint,
        { ...endpointContext, bundle: stored, url: publicPath(`/r/${stored.meta.id}`, base), publicOrigin: deployment.publicOrigin },
        replayReceipt(base, stored),
      );
    if (bundle.suiteRun) {
      await store.assertSuiteRunCanAttach(bundle.suiteRun.suiteId, bundle.suiteRun.runId, bundle.meta.id);
      const existing = await store.load(bundle.meta.id);
      if (existing) {
        if (JSON.stringify(existing) !== JSON.stringify(bundle)) throw new HttpError(409, 'replay already exists');
        await store.attachReplay(bundle.suiteRun.suiteId, bundle.suiteRun.runId, bundle);
        return json(200, receipt(bundle), { cacheControl: REVALIDATE });
      }
    }
    await store.save(bundle);
    if (bundle.suiteRun) await store.attachReplay(bundle.suiteRun.suiteId, bundle.suiteRun.runId, bundle);
    // why: posters and previews are rendered from rrweb; a video replay has none, so its jobs could only fail.
    if (!isVideoReplay(bundle)) requestListMedia(deployment, bundle.meta.id);
    void store.pruneSoon();
    await runAfterUpload(registry, bundle, user, hooks, publicPath(`/r/${bundle.meta.id}`, base));
    return json(201, receipt(bundle), { cacheControl: REVALIDATE });
  };
}

/** `POST /api/replays`, the plugins' upload aliases (`api.uploadEndpoint`) and `POST /api/replays/import`. */
export function uploadRoutes(services: ApiServices) {
  const upload = withFormatHeader(uploadHandler(services));
  return [
    defineRoute({ method: 'POST', path: '/api/replays', handler: upload }),
    ...[...services.registry.uploadEndpoints.keys()].map((path) => defineRoute({ method: 'POST', path, handler: upload })),
    importRoute(services),
  ];
}
