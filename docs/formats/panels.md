# App panels

An app can show its own state next to a recording: what a local store held, which flags were on, what a sync did. The app
reports it, the replay stores it as the optional `panels` block of `replay.json`, and the viewer adds one tab per panel. Nothing in
the format is specific to one app. The JSON Schema is the `panels` block of [`replay.schema.json`](replay.schema.json).

## Reporting from the app

The recorder installs `window.__REPLAYS_PANELS__` while it records. Call it only if it is there, so the same code runs without a recorder.

```ts
const panels = window.__REPLAYS_PANELS__;
panels?.set('local-store', {
  title: 'Local store',
  chips: [{ label: 'sync', state: 'enabled' }],
  summary: { columns: ['collection', 'rows', 'state'], rows: [['tasks', 412, 'ready'], ['tags', null, 'loading']], status: ['ok', 'muted'] },
});
panels?.event('local-store', { label: 'tasks ready', level: 'info', kind: 'collection', data: { rows: 412, elapsedMs: 180 } });
```

- `event(panelId, { label, level?, kind?, data? })` adds one event at the current time.
- `set(panelId, { title?, summary?, chips? })` replaces the panel's title, summary table and chips. The latest call wins.
- A panel id is a slug (`a-z`, `0-9`, `-`, at most 40 characters). Calls with a bad id, an empty label or a ninth panel are ignored.
- A panel's `observedFrom` is set when it first receives any call. Time before it is shown as "Not observed yet".
- Buffers are capped. The oldest events go first and the panel's `dropped` count says how many.
- The in-page recorder captures panels only when it runs with `privacy.sanitize: false`; with the default privacy they are ignored. The CLI capture (`replays capture`) is run by the developer on their own page, so it always collects them.

## Shape

| Field | Limit |
| --- | --- |
| `panels.version` | `1` |
| `panels.items` | at most 8 panels, 256 KiB in all |
| panel `id` / `title` | slug up to 40 / up to 60 characters |
| panel `observedFrom` | required, ms from the first event |
| `summary` | up to 6 columns, 200 rows of scalars, optional per-row `status` (`ok`, `warn`, `error`, `muted`) |
| `chips` | up to 200 `{ label, state }`; state is `enabled`, `disabled`, `unknown`, `ok`, `warn` or `error` |
| `snapshots` | up to 100 `{ at, summary?, chips? }`, oldest first; none before `observedFrom` or the snapshot before it |
| `events` | up to 2000 `{ at, label, level?, kind?, data? }`; `label` up to 160, `kind` up to 40, `data` up to 12 flat scalars |

A scalar is a string (up to 200 characters), a number, a boolean or `null`. `null` in a summary cell means the app did not have the value;
the viewer shows it as "not captured", which is different from `0`.

## State that changes

`summary` and `chips` hold one state. When the state changes during the recording, a producer can add `snapshots`: each one
replaces the summary and chips from its `at` until the next, and the top-level `summary` and `chips` hold from `observedFrom` until
the first snapshot (leave them out when there is nothing to show then). Two snapshots may share a time; the later one wins. A
snapshot with neither field says the state was empty at that point. A native app's view tree taken at several points of a test run is
one example. The in-page recorder keeps only the latest `set()`, so snapshots come from bundles that other tools write.

## Recommended event shape

For anything that loads data, use the same event shape so panels read alike:

```json
{ "label": "tasks ready", "kind": "collection",
  "data": { "entity": "tasks", "source": "saved", "state": "ready", "rows": 412, "elapsedMs": 180, "reason": "cold start" } }
```

`source` is `saved`, `network` or `realtime`; `state` is `loading`, `ready` or `error`. Use `rows` and `elapsedMs` when known and `reason` for why it ran.

## Redaction

Strings are cleaned when the panel is captured and again on upload: secret-like keys are dropped from `data`, tokens and email addresses
are masked, query strings and fragments are cut from any URL in a label, cell or data value, and a value that is only an email address is
dropped (from `data`) or becomes `null` (in a summary cell). Event `kind` labels are cleaned the same way. Host `redaction` text rules apply too.

## In the viewer

Each panel is a tab titled with its `title`. It shows the chips, the summary table and the event list. The event at the playhead is
highlighted and clicking an event seeks to it. A panel with snapshots shows the state at the playhead and a line saying which moment it
is from (for example "Showing the state at 0:15.7, 2 of 3"); before its first state it says none was reported yet. Trimming and cuts
move snapshots with the rest of the recording, and one taken inside a cut moves to the cut point, since that state still held after it;
one in the trimmed tail, in a cut that runs to the end, or after the recording ends is dropped, since no moment of the edited
recording reaches it. The "2 of 3" count leaves out states no moment shows, such as the earlier
of two snapshots at one time. Before `observedFrom` the summary and chips say "Not observed at this point" and the list
starts with a "Not observed yet" divider. When two recordings are compared side by side, each column shows its own panel, and a recording
without it shows "Not captured in this replay".
