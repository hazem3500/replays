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

A run's spec wins over the bundle's. The Overview tab is always there: with neither spec it shows what can be counted from the recording. Compared recordings share one Overview; see [Comparing recordings](#comparing-recordings).

## What shows at a glance

The Overview is watched while the recording plays, so on a desktop it fits its panel and does not scroll. You do not
author for this: the viewer picks what to show from the spec you already write, in this order of priority.

| Priority | What                  | From                                                                     | In the panel                                                                                                               |
| -------- | --------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| 1        | The answer            | the `verdict` (else a summary's result line, else counted failures)      | One line: result and title. The `detail` is in Details                                                                     |
| 1        | The headline number   | the `stat` marked `headline`                                             | Its own strip under the answer: each recording on one time axis, counting as its rows land. See [below](#the-number-the-verdict-is-about) |
| 2        | Numbers that count up | every `stat`, and a version 2 metric with a `query`                      | "So far": the count at the playhead, "of" its end value, and where its events fall on the recording                        |
| 3        | Where to look         | `guide` steps, `beats`, version 2 `lookHere` and `moments`               | One line a step: time, title and the tab it opens. The step being played is marked. `detail` and beat notes are in Details |
| 4        | Written results       | `scorecard` and `scenarios` rows, a version 2 metric with only a `value` | "Measured outside this recording": the same at any moment, in quieter type, never shown as counting                         |
| 5        | Context               | the recording's own context                                              | One line of headline facts; "All context" opens the rest                                                                   |

Everything else opens on demand from "Details": verdict details, step details, `note` blocks, the scenario grid with
its takes, the version 2 hero and charts, review and run notes, and the full context.

When the panel is short the context line folds away first, then each list keeps as many rows as fit and says how many
more there are ("3 more numbers", "1 to 4 of 12" with "All steps"). The step list turns a page at a time as the
recording plays, so rows never slide. Nothing is cut off silently. Numbers that count up are kept before written
results. On a phone, or when one row of each list cannot fit, the page scrolls instead, with the numbers that count up
pinned at the top.

A number is shown as counting only when the viewer can count it from the recording: a `stat` matcher, or a version 2
`query`. A total you typed (a scorecard cell, a metric `value`) has nothing to count, so it stays under "Measured
outside this recording", in quieter type. To make a number live, give it a matcher.

## The number the verdict is about

A verdict such as "A reconnect now costs 6 reads instead of 14" is about one number. Make that number a counted
`stat` and mark it `headline: true`, so a reviewer watches it happen instead of reading it in a table:

```json
{
  "type": "stat",
  "label": "Reads after the connection is back",
  "count": "network:GET *",
  "fromStep": 2,
  "headline": true,
  "better": "lower"
}
```

The headline is drawn on its own, above the other numbers: every recording on the seek bar's time axis, a mark where
its matching rows land (rows close together are one mark), a large count for each recording, and one line of words on
each. The part before `from` or `fromStep` is hatched and named under the axis. Before a recording's rows arrive it
says when they land and shows an empty slot there; the count climbs one row at a time as the playhead crosses a mark;
once every recording has played its part the heading says the difference in words ("8 fewer than main, 57% less").
Until then it says "Result still to come". A mark is a button that seeks to it.

- **Only real rows are counted.** Nothing moves toward a total you typed. If the count does not reach the number in
  your verdict, the matcher or its start is wrong, or the verdict is.
- **Start the count where the comparison starts.** Use `fromStep` when both recordings have the step (each uses its
  own step's time), `from` for a fixed time. Without either the whole recording is counted.
- **Do not repeat it.** A `scorecard` row, or a `scenarios` row with a single take, that has the headline's label, no
  unit and the counted totals under the same recordings is left out of the panel (it stays in Details). A row under
  another label always stays. Keep written rows for results measured somewhere else: more takes, another scenario,
  another commit.
- **Both recordings must reach the start.** When one of two recordings does not have the `fromStep` step, its lane
  says "Not recorded" and the heading says no difference can be shown; a missing count is never read as zero.
- **One headline a spec.** In a comparison the headline of the recording that gives the answer is used, and every
  recording is counted with it from its own rows.

### Failures

Do not add a "Failed requests" stat by habit. A whole-recording failure count says something about a comparison only
when the recordings differ, and it draws the eye in red when they do not. Add one when failures are what the change
is about, and start it where the comparison starts (`fromStep`).

When a `good: "zero"` count is the same on every compared recording (the same rows, none of them inside the part the
headline counts) it becomes one quiet line, "Failed requests: 2 in both recordings, before counting starts", with a
link that opens the filtered Network or Console list. A failure only one recording has, more of them on one
recording, different rows, or one inside the counted part always stays a number in its column.
The quiet line needs a headline with a start (`fromStep` or `from`). A headline with no start counts the whole
recording, so there is no "before" to fold into and every shared failure stays a number in its column.

## Comparing recordings

When recordings are compared, the Overview is one full-width page about the comparison, built from each recording's own
spec. Nothing is authored again, and version 1 and version 2 specs mix.

- **One answer.** With a declared baseline (a suite's `baseline` target) the answer is the other recording's verdict.
  Without one it is the verdict of the recording picked under "Showing". A baseline's own pass is not repeated. A fail
  or a partial on any other recording is listed under that recording's name. With four or more recordings, the headline
  counts them too ("Mixed · 1 of 4 replays failed"); failures counted from a recording nobody wrote a verdict for are
  named too ("1 failed request").
- **Numbers.** One row a label, one column a recording under its name and colour. A `stat` any one recording declares
  is counted on every recording from its own rows, each on its own playhead. A `scorecard` or `scenarios` row is placed
  under the recordings its `baselineLabel` and `candidateLabel` name (or the declared baseline and the other recording
  when exactly two are compared); otherwise it keeps the author's own side names. The same row written by two
  recordings is shown once.
- **Where to look.** Steps from different recordings become one row only when they are the same step: the same kind,
  the same `title` (ignoring case, spacing and run-specific ids), the same `tab` and the same `filter`, in the same
  order. The row shows each recording's own time. A title that repeats within one recording's list is never merged,
  and neither is a similar title or a nearby time. A step only some recordings have keeps its own row and says so
  ("Only in After"). When a single recording wrote all the steps the heading says "from After" once, and a step given
  as a `step` index is found in the other recordings when that recorded step occurs there exactly once. Picking a row
  moves the recordings to that moment and opens its tab.
- **Context.** What is the same everywhere is said once; the line lists only what differs, with each recording's value.
- **One recording's own material.** Notes, the scenario grid and version 2 slots are in Details, on the comparison tab
  under the recording's name and colour or on that recording's own tab.

To make two specs line up, give matching steps the same `title`, `tab` and `filter`, and matching stats the same
`label`. No comparison spec is needed. A recording without a spec adds its counted numbers and, when no recording wrote
steps, its recorded steps.

With room for a column per recording the panel has a columns button: on, the Overview is the merged page and the other
tabs split into columns; off, every tab including the Overview is about the recording picked under "Showing".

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
| `stat` | `label`, `count`, `good?` (`zero` or `nonzero`), `from?` or `fromStep?`, `headline?`, `better?` (`lower` or `higher`) | A number that counts up as the playhead moves. `good: "zero"` turns it red above 0; `nonzero` turns it red while it is 0. `from` (ms on the replay's clock) or `fromStep` (index of a recording step) starts the count there, so rows before it are not counted. `headline: true` (one stat a spec) makes it [the number the verdict is about](#the-number-the-verdict-is-about); `better` says which way is an improvement. |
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
"Review notes" for the suite and "Run notes" for the run. A summary alone makes the tab appear,
so the tab shows when there is an authored spec or a summary and is hidden when there is neither. In the panel the
result line is the one-line answer and the notes open from Details.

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
| `changes` | up to four metrics, a fixed `value` or a live `query` | failed requests and console errors, each only when there are any, with the recording's total and count so far in small print |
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
