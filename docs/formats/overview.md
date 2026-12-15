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
| A run you register by hand | `replays suite run add\|set <suite> <run> --overview @spec.json`; `--overview none` removes the spec, and the Overview falls back to the default layout |
| A replay bundle | the optional `overview` block of `replay.json` |

A run's spec wins over the bundle's. The Overview tab is always there: with neither spec it shows the default layout. In compare view a side without a spec shows the default layout in its column.

## Shape

`{ "version": 1, "blocks": [ ... ] }`, at most 12 blocks and 32 KiB. The verdict leads; the other blocks render in order.

### Guide blocks

| Block | Fields | Shows |
| --- | --- | --- |
| `verdict` | `result` (`pass`, `fail` or `partial`), `title`, `detail?` | The answer in one line, with a coloured pill. At most one per spec; it always leads the tab. |
| `scorecard` | `rows`: `{ label, baseline, candidate, unit?, better? }` (1 to 8), `title?`, `baselineLabel?`, `candidateLabel?` | What changed: a table of metric, baseline, this run and change. `better` (`lower` or `higher`) colours the change green or red; without it the change is plain. |
| `guide` | `steps`: `{ title, detail?, tab?, filter?, at?, step? }` (1 to 5), `title?` | Where to look: numbered buttons. A click sets the filter, seeks to `at` (or to step `step`) and opens `tab` (`network`, `console`, `performance`; `context` still works and opens the Overview, where context now lives). A step needs at least one of `tab`, `at` and `step`. |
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

## Layouts with slots (version 2)

A version 2 spec picks a designed page and fills its named slots with data; the viewer owns every pixel. Version 1 specs
keep rendering as before. Source of truth: [`src/shared/overview-layout.ts`](../../src/shared/overview-layout.ts).
Example: [`sample/overview-layout-review.json`](../../sample/overview-layout-review.json).

`{ "version": 2, "layout": "review" | "story", "slots": { ... } }`

| Slot | Holds | Default when empty |
| --- | --- | --- |
| `verdict` | result, title, summary | pass, or the first failed request or console error |
| `hero` | a still at `at` or `step`, or `"bind": "timeline"` to follow the playhead | where it first went wrong, else how it ended |
| `lookHere` | exactly three cards, each opening a tab with a filter at a moment | failed request, console error, slowest interaction, then first and last step |
| `changes` | up to four metrics, a fixed `value` or a live `query` | requests, failed requests, console errors and steps, each the recording's total with the count so far in small print |
| `timeline` | moments at `at` or `step`, with an optional tone | named steps plus every failure; notes people add always stay |
| `data` | `chart`, `counter` and `tracks` blocks reading a series | requests chart and event tracks |

### Playback as input

Any card, metric, moment or data block can carry `when: { from, until, step, playing, side }`. The viewer evaluates it
against each column's own playhead, so a side-by-side view never shares one clock. A block outside its window stays in
place, dimmed, so the page never jumps. Clicks run one of three wired actions: `seek`, `open` (tab, filter and time) or
`note` (adds a moment at the playhead). There are no links and no code.

### Series

`network.requests`, `network.failed`, `console.entries`, `steps`, `perf.fps`, `perf.interactions` and `perf.layoutShift`,
each with an optional plain filter (`method`, `url`, `status`, `level`, `text`) and a fold (`count`, `rate` or `latest`).
A series the recorder never measured shows a plain empty state, never a line of zeros.

### Attaching and editing

Attach a spec the same three ways as version 1, or keep it as a living document beside the bundle:

| Call | Does |
| --- | --- |
| `GET /api/replays/<id>/overview` | the stored spec, or the bundle's |
| `PUT /api/replays/<id>/overview` | a whole spec naming its `revision`; a stale one gets 409 with the current spec |
| `PATCH /api/replays/<id>/overview/blocks/<block>` | `{ revision, by, set }` for one block |
| `POST /api/replays/<id>/overview/notes` | `{ at, text, by }`; appends, so it never conflicts |

A block a person edits in the viewer is pinned: agent patches to it are refused unless the call passes `force`. Add `?overview=default` to a replay link to see the page with every slot at its default.
