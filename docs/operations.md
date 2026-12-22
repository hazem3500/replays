# Operations

## Deploying

The server is one Node process (`node --experimental-strip-types src/server/main.ts`, Node 22.22+ in 22.x, 24.11+ in 24.x, or 26+). The Dockerfile
builds the viewer and runs the server as an unprivileged user on port 8080 with a `/data` volume:

```bash
docker build -t ghcr.io/hazem3500/replays .                                    # image without Chromium and ffmpeg
docker build -t ghcr.io/hazem3500/replays:render --build-arg WITH_RENDER=1 .   # + video export and list posters (Chromium, ffmpeg)
docker compose up --build                                       # see docker-compose.yml
```

Nothing in this repository pushes an image. If you publish one, see [releasing.md](releasing.md).

Put TLS in front (a reverse proxy, an ingress, a tunnel) and choose an auth adapter; `AUTH_MODE=none` on a reachable
address is logged as a warning on purpose. Health check: `GET /healthz` → `200 ok`, no auth.

Under a prefix (`BASE_PATH=/replays`) the process serves `/replays/…`; a proxy that strips the prefix before
forwarding works too.

### Several hosts, one process

`hosts` in the config file gives a host its own base; every other host keeps `basePath`:

```json
{ "basePath": "/tools/replays", "hosts": { "replays.example.com": { "basePath": "/" } } }
```

`https://replays.example.com/r/abc` and `https://intranet.example.com/tools/replays/r/abc` are then the same replay from
one process. The base is picked from the request's `Host` (port and case ignored). Host names are checked at start (plain
DNS names: no scheme, port, path or wildcard); a bad one stops the server with a message naming it. With any entry, every
response carries `Vary: Host` (index.html, redirects, upload receipts and `/api/config` included), so a shared cache never
serves one host's page to another. The host only shapes routes and links; access is decided by the auth adapter, the same
on every host. In `--dev`, Vite serves the page at the default base only.

Behind a gateway that rewrites `Host` to its own upstream name, set `TRUST_FORWARDED_HOST=true` (or
`"trustForwardedHost": true`): the base then comes from the last `X-Forwarded-Host` value, the one the nearest proxy wrote,
and `Vary` names both headers. Only turn it on when that proxy always sets the header itself; otherwise a client could pick
its own base (which changes links, never access).

### Static viewer on a CDN

`replays build-static --out site [--base /replays] [--config replays.config.ts]` copies the built viewer (`dist/client`,
from `pnpm build` or the installed package) to `site/` and stamps `index.html` exactly as the server would per request:
base path, product name, logo, theme tokens and `theme-color`, beta flags, comments and the plugins' browser entries.
`--base` defaults to the configured `basePath` (`BASE_PATH`); the environment applies as for `serve`. `render.html`, the
server-side render's page, is left out (`--include-render` copies it). From code: `buildStatic({ out, base })` from
`@hazem3500/replays/server`; `renderIndexHtml(html, options)` is the stamping alone.

The viewer still talks to the API at the base on the **same origin**: route `<base>/api/*` (and `<base>/_plugins/*`
when a plugin has browser entries) to the server, everything else to the bucket. On the bucket:

| Path | Cache-Control | Why |
| --- | --- | --- |
| `<base>/index.html`, and any page path that falls back to it | `no-cache` | It names the current asset hashes and carries the branding; revalidate on every load |
| `<base>/assets/*` | `public, max-age=31536000, immutable` | Content-hashed file names: a new build writes new names |

Serve `index.html` for unknown paths under the base (the viewer routes `/r/<id>` and `/s/<suite>` itself), for example
a "not found page" of `index.html` with status 200. Rebuild the static files when the branding, base or plugins change:
nothing is read at request time. Server-only features keep working through the API (video export, posters, comments).

## Server-rendered pages (TanStack Start)

Pages are served through the TanStack Start build (`dist/start`, from `pnpm build`) inside the same server: the HTML
document, its head (branding, theme colour, the deployment's `app-*` metas) and the hydration scripts come from the
server, while the API, plugins, auth and request policy stay exactly as they are. The index is rendered on the server
with its lists in the page, fetched in process with the visitor's own credentials, so it shows on a slow phone without
waiting for the app's JavaScript; the viewer, editor, suite and plugin pages render in the browser.

`REPLAYS_SSR=0` serves the stamped `index.html` instead (the single-page app, as before). So does a server whose
`dist/start` is missing or fails to load (logged at startup), and the dev server. A page whose server render fails
before sending anything (the error is logged) is served the same way. `replays build-static` is unaffected.

## Storage and scaling

- `STORAGE=fs`: one instance per `DATA_DIR`. Back the directory up like any data volume.
- `STORAGE=s3`: several instances can share a bucket (uploads use create-only writes; suite registration uses
  compare-and-swap writes). Lists are cached for 5 s per instance.

## Converting stored replays

`replays migrate` copies a whole store into another and converts every replay on the way, for a change of storage backend
or of stored format (for example a distribution that wrote an older shape, [downstream-migration.md](downstream-migration.md#5-stored-data-and-producers)):

```bash
replays migrate --from <store> --to <store> [--translate ./translate.mjs] [--config path] [--dry-run] [--report out.json]
replays migrate --compare --from <store> --to <store>
```

- **Stores.** `fs:<dir>` (a `DATA_DIR`), `s3:<bucket>[/prefix]` (region, endpoint and credentials from the usual `S3_*` and
  `AWS_*` variables) or the id of a storage backend a plugin of the config registers (`gcs`), configured by the environment as
  `STORAGE=<id>` would be. `fs` and `s3` alone are the built-in drivers configured by the environment. A plugin backend reads one
  environment, so to move between two buckets of the same plugin, go through an `fs:` copy.
- **Translation.** `--translate` names a module whose default export is `(rawReplayJson, info) => rawReplayJson` (`info`: `id`,
  `key`, `profiles`); a named `translateSuite` converts `_suites/<id>.json` the same way. It may be async. Without one, documents
  are copied as they are. [`examples/migrate/translate.mjs`](../examples/migrate/translate.mjs) converts the older downstream
  format; keep the translation idempotent so it can also back a plugin's `prepareUpload`.
- **Checks.** Every translated bundle must pass the core validator (and `context.fields` the config's context schema), keep its
  id, and gets the same privacy pass as an upload. One that does not validate is reported with the reason, and nothing of its
  prefix is written. The exit code is 1 when anything failed.
- **What is copied.** Each replay prefix: the converted `replay.json`, a fresh `meta.json`, and the other objects as they are
  (`comments.json`, `edits.json`, `keep.json`). Derived posters, opening stills, preview clips and render caches are copied only when the replay is unchanged; source `session.mp4` is dropped by default (the public API can opt into `sourceVideo: 'copy-if-unchanged'`). Suites with their keep markers, prefixes
  without a bundle (a committed sample's comments or edits) and plugin data (`_malleable/`) too.
- **Idempotent.** Writes are create-only: the target's objects are never overwritten, a second run reports everything as
  `unchanged`, and an interrupted run resumes. A target holding a *different* `replay.json` for an id is a failure, not an
  overwrite.
- **Retention age is preserved.** Server-owned `upload-age.json` / `_suites/<id>.upload-age.json` metadata carries the source storage upload time through repeated migrations; the store uses it for expiry and pruning. Client `capturedAt` / suite `createdAt` never controls retention. Invalid or later-than-upload metadata cannot extend the window. Kept
  replays and suites stay kept.

Procedure: snapshot the source; `--dry-run --report dry.json` and read the failures; convert into a new, empty target (never the
live one); `--compare` the two stores, which prints each changed list summary field by field (`GET /api/replays` without
the retention fields) and what exists on one side only; point a staging server at the target; switch. The same is available
as a library:

```ts
import { compareStores, FsStorage, migrateStore } from '@hazem3500/replays/server';

const report = await migrateStore({ from: new FsStorage('/backup'), to: target, translate, dryRun: true, concurrency: 8 });
// report.converted[] { id, kind, translated, written }, report.unchanged[], report.failed[] { id, kind, reason }
const diff = await compareStores({ from: new FsStorage('/backup'), to: target });
```

## Retention

`RETENTION_DAYS` (default 30, `0` = never) counts from the *server's* upload time, never the client-supplied capture
time. A sweep runs right after start (in the background: the server listens first, after one listing proves the store
is reachable), every six hours and (throttled) after uploads, and logs one line:
`retention sweep: removed N of M replays and K of L suites in T ms` — alert on that line going missing. **Kept**
replays and suites, replays attached to a kept suite, and the committed samples never expire. The app is the only
deleter; do not add a bucket lifecycle rule.

When the sweep removes a replay it keeps a small record of it as `_expired/<id>.json`
([formats/expired-replay.schema.json](formats/expired-replay.schema.json)): the title, host, recorded and removed dates,
the retention window and the profile. It keeps nothing of the recording itself (no events, URL, comments or media). The
index lists these under "Show expired" and a suite whose recordings are gone says when and why. Records last
`RETENTION_EXPIRED_DAYS` after the removal (default 30); `0` keeps none and drops existing records on the next sweep.
They are served at `GET /api/expired-replays`, behind the same authentication as the replay list.

## Tracing (optional)

Set `OTEL_EXPORTER_OTLP_ENDPOINT` (any OTLP collector or backend) to export traces; unset, the OpenTelemetry SDK is
never even loaded. `OTEL_EXPORTER_OTLP_PROTOCOL` is `http/protobuf` (default) or `grpc`; the standard `OTEL_*`
variables (`OTEL_SERVICE_NAME`, `OTEL_TRACES_SAMPLER`, headers, …) apply. Spans carry route templates, methods, status
codes, replay/suite ids, sizes, counts and durations: never titles, URLs, recorded content, identities or error
messages. Incoming `traceparent` headers are continued. `OTEL_TRACES_EXPORTER=console` prints spans for a quick look.

## Video export and list posters (optional)

With Chromium and ffmpeg available (`WITH_RENDER=1` image, or `CHROMIUM_PATH` / `FFMPEG_PATH`), the viewer can render a
replay to MP4 and the index shows poster images and hover previews. Without them these features switch themselves off.
`RENDER_DISABLED=1` / `POSTERS_DISABLED=1` force them off. Rendering runs in a headless browser that can only reach a
loopback-only route guarded by a per-process token. In containers Chromium runs with `--no-sandbox`
(`CHROMIUM_NO_SANDBOX=1`) and relies on the container's isolation.

## Background music

An edited replay can carry one background track, laid under the finished video in the MP4 export (the beta editor; see
the README). The host provides the recordings: list them under `music.tracks` in the config file. The package ships no audio.

```json
{
  "music": {
    "tracks": [
      {
        "id": "calm-morning",
        "title": "Calm morning",
        "artist": "Ada Example",
        "file": "./music/calm-morning.mp3",
        "license": "CC0 1.0",
        "licenseUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
        "durationMs": 95000
      }
    ]
  }
}
```

- `id` (lowercase letters, digits and dashes, unique), `title` (1 to 80 characters), `file` and `license` are required. A relative
  `file` is relative to the config file's directory. Allowed files: `.mp3 .m4a .aac .ogg .oga .opus .wav .flac`. At most 100 tracks.
- `license` (up to 120 characters) is the licence the host holds the recording under. It is required so every track in the
  library has one on record; it is shown next to the track in pickers and `replays edit <id> music list`. `licenseUrl` (http or https),
  `artist` (up to 80) and `durationMs` are optional.
- Startup fails, naming the field, for a missing licence, a repeated id, an unknown key, a missing or unreadable file or an
  extension that is not audio. No tracks means the feature is off.
- The music's clock is the exported video's: it starts with the video, repeats while the video is longer than the track, fades
  out over the last two seconds and plays at the entry's volume (0 to 1, default 0.4). Cuts and speed-ups neither chop nor
  speed it.
- Exports are cached per edit list version, and the version includes the track id and volume. If you replace a recording's
  file, give it a new id; a changed file under the same id would not re-render exports that already exist.
- A track id the library no longer lists plays as silence: the export still succeeds, without an audio stream, and the server
  logs one line. Without music an export has no audio stream at all.
- Uploading tracks from the browser is not supported in this version.

Routes, behind the auth adapter and mounted with the beta editor when the library lists a track (otherwise `404`):

| Route | Answer |
| --- | --- |
| `GET /api/music` | `{ "tracks": [{ "id", "title", "artist?", "durationMs?", "license", "licenseUrl?" }] }`, never a file path; `private, no-cache` with an ETag |
| `GET`, `HEAD /api/music/<id>` | the audio with its content type, `accept-ranges: bytes` and single `Range` requests (`206`, `416`); unknown id `404`; other methods `405` |

`GET /api/config` carries `music: true` when the library lists a track (the field is absent otherwise). From the terminal: `replays edit <id> music set <track>
[--volume 40%]`, `music rm` and `music list`.

## Limits

Uploads: 25 MB of JSON (also after gzip decompression), 100 MB for an attached video, 64 KB for suite registrations.
Context: 16 KB. Performance entries: 500 per replay.
