# Overview spec

The Overview tab guides a reviewer through a replay so they do not have to sift through the tabs: a verdict first, then
what changed, then a short list of places to look, each a button that opens the right tab with its filter set at the
right moment. Counts and moments that follow the playhead sit below.
An author or the agent that recorded a suite attaches a spec: plain data from a small fixed vocabulary, no code, with
every piece of text capped short so the tab never turns into a wall of prose. The viewer renders the same way either way.
Source of truth: [`src/shared/overview.ts`](../../src/shared/overview.ts) and
[`src/shared/overview-blocks.ts`](../../src/shared/overview-blocks.ts). Examples:
[`sample/overview-client-requests.json`](../../sample/overview-client-requests.json) (a pull request against main) and
[`sample/overview-live-sync.json`](../../sample/overview-live-sync.json) (one recording's story).

## Where it goes

| Where | How |
| --- | --- |
| A suite plan run | `"overview": { ... }` next to `focus` (`replays suite record --plan`) |
| A run you register by hand | `replays suite run add\|set <suite> <run> --overview @spec.json`; `--overview none` removes it, and the tab with it |
| A replay bundle | the optional `overview` block of `replay.json` |

A run's spec wins over the bundle's. With neither there is no Overview tab and the inspector opens as it always did. In compare view the tab shows when any side has a spec; a side without one says so in its column.

## Shape

`{ "version": 1, "blocks": [ ... ] }`, at most 12 blocks and 32 KiB. The verdict leads; the other blocks render in order.

### Guide blocks

| Block | Fields | Shows |
| --- | --- | --- |
| `verdict` | `result` (`pass`, `fail` or `partial`), `title`, `detail?` | The answer in one line, with a coloured pill. At most one per spec; it always leads the tab. |
| `scorecard` | `rows`: `{ label, baseline, candidate, unit?, better? }` (1 to 8), `title?`, `baselineLabel?`, `candidateLabel?` | What changed: a table of metric, baseline, this run and change. `better` (`lower` or `higher`) colours the change green or red; without it the change is plain. |
| `guide` | `steps`: `{ title, detail?, tab?, filter?, at?, step? }` (1 to 5), `title?` | Where to look: numbered buttons. A click sets the filter, seeks to `at` (or to step `step`) and opens `tab` (`network`, `console`, `performance` or `context`). A step needs at least one of `tab`, `at` and `step`. |
| `scenarios` | `rows`: `{ label, baseline, candidate, note? }` (1 to 30), `title?`, `unit?`, `better?`, `baselineLabel?`, `candidateLabel?` | One row per scenario with a bar for each side, drawn from the median of the takes; the takes show beside it. Rows that changed come first and unchanged rows fold away. |

`baseline` and `candidate` in a scenario are a number or 1 to 10 numbers, one per take. Side names default to
"Baseline" and "This run"; use the names your reviewers know, such as `main` and `PR`.

A guide step's `filter` needs `tab` `network` or `console`. On Network it is the search text, or `failed`, `slow` or
`focus` for those views. On Console it is the search text, or a level (`error`, `warn`, `info`, `debug`). Under the
title each step reads where it goes, such as "Network · clients · 0:04.8".

### Live blocks

| Block | Fields | Shows |
| --- | --- | --- |
| `stat` | `label`, `count`, `good?` (`zero` or `nonzero`) | A number that counts up as the playhead moves. `good: "zero"` turns it red above 0; `nonzero` turns it red while it is 0. |
| `beats` | `beats`: `{ at?, step?, title, note?, chips? }` (1 to 60) | The moments. A beat needs `at` (ms on the replay's clock) or `step` (index of a recording step; its time is used when `at` is absent). The current beat is accented, later ones are dimmed, and a click seeks. A chip counts a matcher inside the beat, from its start to the next beat's, and shows only above 0. |
| `note` | `text`, `from?` | One line of text; with `from` (ms) it appears once the playhead gets there. |

### Text limits

Text is one line of plain text. Verdict titles take 100 characters, guide step titles and beat titles 80, labels and
block titles 60 (stat labels 40), details and scenario notes 160, notes 240, side names 24 and units 16. Queries,
e-mail addresses and opaque tokens are removed from it, and the host's redaction rules apply, when the spec is read
from a file or a plan. Numbers, tabs, times and filters stay as written.

## Matchers

A `count` or a chip's `match` is one of:

- `steps`: the recording's steps (not folded ones, not the stop step).
- `network:[METHOD ]pattern`: requests whose URL contains the pattern, optionally only for one method. `*` matches any run of characters. `network:failed` is every failed request and `network:*` every request.
- `console:pattern`: console entries whose message contains the pattern. A bare level (`error`, `warn`, `info`, `log`, `debug`) matches the level instead.

Matching is case-insensitive. A matcher that finds nothing counts 0; it is not an error.

A chip's `label` may use `#` for the count (`# failed`); without one it reads `<count> <matcher>`. `tone: "danger"` is the only tone and is meant for errors.

## Review summaries

A suite's review summary and a run's own summary are free text, so the Overview keeps them short: when a spec has no
`verdict`, the summary's result line (`Result: pass ...`) becomes the verdict, and the full text folds away under
"Review notes" for the suite and "Run notes" for the run, closed until clicked. A summary alone makes the tab appear,
so the tab shows when there is an authored spec or a summary and is hidden when there is neither. In compare mode each
column shows its own run's verdict and notes.

## Version 2: editable blocks (concept)

`{ "version": 2, "rev"?: number, "blocks": [ ... ] }`, at most 40 blocks and 48 KiB. Version 1 specs keep rendering as
above; anything else renders as editable blocks. Source of truth:
[`src/shared/overview-v2.ts`](../../src/shared/overview-v2.ts) and
[`src/shared/overview-series.ts`](../../src/shared/overview-series.ts). Example:
[`sample/overview-blocks-demo-shop.json`](../../sample/overview-blocks-demo-shop.json).

Every block has a stable `id` (`[a-z0-9-]`, up to 40 characters) and a `type`: `verdict`, `callout`, `moment`, `frames`,
`diff`, `steps`, `note`, `chart`, `counter` or `track`. Shared optional fields: `by` (`agent` or `human`), `pinned`,
`hidden`, `when`, `live`, `side`.

### Playback as input

Blocks never run code. They read playback through these fields only:

| Field | Effect |
| --- | --- |
| `when` | `{ from?, to? }` in ms, or `{ step }` (a step title or index): the block shows only inside that window. |
| `live` | `current` highlights the block while the playhead is inside it, `tick` ticks it once passed, `none` keeps it still. |
| text tokens | `{step}` (current step title), `{time}` (the clock) and `{count}` (the first counter's value) are filled as plain text. |
| `side` | `base` or `head`: in compare view the block shows only in that column. Each column reads its own run's playback. |
| `chart`, `counter`, `track` | Take the playhead as their x or their value. A click or drag on a chart seeks. |

Actions are the only way a block changes the viewer: `{ do: "seek", at?, step? }`, `{ do: "open", tab, filter? }`,
`{ do: "compare", at? }` and `{ do: "note" }` (a note at the playhead). Links outside the app are never rendered.

### Data series

| Series | Captured from |
| --- | --- |
| `network.requests`, `network.failed` | the network log |
| `console.errors`, `console.warnings`, `console.messages` | the console log |
| `steps` | the recording's steps |
| `perf.long-tasks`, `perf.slow-interactions`, `perf.layout-shifts` | the performance track |
| `perf.fps` | the performance track's frame timing, when the recorder captured it |
| `perf.memory`, `perf.cpu` | not captured yet: always an empty state |

A `filter` is `{ method?, url?, status?, text? }` (`*` in `url` matches any run of characters). Charts take `agg`
`rate` (per second), `count` (running total) or `value` (one stem per sample); counters take `count`, `latest` or `rate`.
A series the recording does not hold renders "not captured" with the reason, never a zero line.

### The overview document

A saved document beats the run's spec, which beats a default built from the session's facts.

| Route | Does |
| --- | --- |
| `GET /api/replays/:id/overview` | `{ overview }`, or `null` when nothing is saved |
| `PUT /api/replays/:id/overview` | `{ writer, blocks, ifRev? }`: replaces the list |
| `POST /api/replays/:id/overview/blocks` | `{ writer, block, after?, ifRev? }`: adds a block after the block `after` (or at the end) |
| `PATCH /api/replays/:id/overview/blocks/:blockId` | `{ writer, patch, ifRev?, force? }`: changes fields |
| `DELETE /api/replays/:id/overview/blocks/:blockId` | `{ writer, ifRev?, force? }`: removes a block |

A `human` write marks the block `by: "human"` and pins it. An `agent` replace keeps pinned blocks and lists them in
`kept`. An agent patch or removal of a pinned block is answered 409 unless it sends `force`; any write with a stale `ifRev` is answered 409, and the caller re-reads and retries.
