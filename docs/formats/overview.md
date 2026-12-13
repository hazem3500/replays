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

## Version 2: a story (concept)

`{ "version": 2, "format": "story", "source": "<text>", "rev"?: N }`. Version 1 specs keep rendering as blocks; readers
switch on `version`. The source is a short text file, not JSON, so an agent writes it the way it writes a commit message
and a person can read it in a diff. Run `replays overview schema` for the grammar and `replays overview lint` to check a
file. Source of truth: [`src/shared/story.ts`](../../src/shared/story.ts); example:
[`sample/demo-shop.story.md`](../../sample/demo-shop.story.md).

```text
---
story: 1
title: Checkout with a bad coupon
---
::verdict[fail] The coupon SPRING10 is rejected: its lookup answers 404.
::counter{series=network.failed agg=count label="Failed requests" good=zero}
::moment[0:07.1]{step=14 tab=network filter=failed} The coupon lookup fails
`GET /api/coupons/SPRING10` answers 404 in 7 ms.
::action[Show the console error]{seek=0:07.2 tab=console filter=error}
::chart{series=network.requests agg=count bucket=250ms label="Requests over time"}
```

**Reading it.** Moments render as a lyrics timeline: the one under the playhead is accented, past ones dim, and the
panel scrolls to keep it in view while playing (`follow: none` turns that off). `::still` shows the recording's own
thumbnail for that time. Counters and charts read the series below up to the playhead; a click or drag on a chart seeks.

**Playback as input.** `{{currentTime}}`, `{{remaining}}`, `{{duration}}`, `{{playing}}`, `{{focusedSide}}` and
`{{currentStep.index|label|id}}` fill in live. `:::when{from to step playing side}` shows its lines only while true and
keeps their space, so nothing below moves. Actions are the only way a story does something: seek, open a tab with a
filter, play, pause, or open the note box at the playhead. There are no scripts and no expressions.

**Series.** Events (`steps`, `network.requests`, `network.failed`, `console.errors`, `console.warnings`,
`console.entries`) take `count` or `rate`. Values (`perf.fps`, `perf.longtasks`, `perf.interactions`,
`perf.layoutShifts`, `perf.paints`, `perf.cpu`, `perf.memory`, `panel.<id>`) also take `latest`, `max` or `sum`.
`filter` narrows a network series by URL text and a console series by message text. A series the recording did not
capture renders "Not recorded"; the viewer never draws a made-up line.

**Writing it.** Three ways, none of them a model inside the viewer:

| Who | How |
| --- | --- |
| An agent | `replays edit <id> story push story.md` (whole text, against the revision it read) or `replays overview add <id> --at 1:23 "..."` (one note) |
| A person | "Note at playhead" or "Edit" in the Overview tab; problems show with line and column while typing |
| Nobody | Without a story the tab builds one from steps, failed requests and console errors, the same text every time |

**Conflicts.** The story is stored beside the bundle as `{ source, rev, pinned }`. A save sends the `rev` it read;
a stale one gets 409 with the current story. Notes append and never conflict. Every block has an id (written as
`id=` or derived from its line); blocks a person changes in the viewer are pinned, and an agent save that changes a
pinned block gets 409 naming it.

**Safety.** Raw HTML is an error at its line and column. Links go to `#t=<time>` (a seek) or `http(s)`; anything else is
plain text. Sentences pass through the deployment's redaction rules before they are stored. A story is at most 32 KiB,
80 blocks, 400 characters a line.

**Compare view.** Each column reads its own run's story with its own playhead; `side=` on a `:::when` limits lines to
one column, and `{{focusedSide}}` names the column the reader last touched.
