# Overview spec

The Overview tab tells a replay's story: a row of counts above a list of moments, all following the playhead.
An author or the agent that recorded a suite attaches a spec: plain data from a small fixed vocabulary, no code. The viewer renders the same way either way.
Source of truth: [`src/shared/overview.ts`](../../src/shared/overview.ts). Example: [`sample/overview-live-sync.json`](../../sample/overview-live-sync.json).

## Where it goes

| Where | How |
| --- | --- |
| A suite plan run | `"overview": { ... }` next to `focus` (`replays suite record --plan`) |
| A run you register by hand | `replays suite run add\|set <suite> <run> --overview @spec.json`; `--overview none` removes it, and the tab with it |
| A replay bundle | the optional `overview` block of `replay.json` |

A run's spec wins over the bundle's. With neither there is no Overview tab and the inspector opens as it always did. In compare view the tab shows when any side has a spec; a side without one says so in its column.

## Shape

`{ "version": 1, "blocks": [ ... ] }`, at most 12 blocks and 32 KiB. Blocks render in order.

| Block | Fields | Shows |
| --- | --- | --- |
| `stat` | `label`, `count`, `good?` (`zero` or `nonzero`) | A number that counts up as the playhead moves. `good: "zero"` turns it red above 0; `nonzero` turns it red while it is 0. |
| `beats` | `beats`: `{ at?, step?, title, note?, chips? }` (1 to 60) | The moments. A beat needs `at` (ms on the replay's clock) or `step` (index of a recording step; its time is used when `at` is absent). The current beat is accented, later ones are dimmed, and a click seeks. A chip counts a matcher inside the beat, from its start to the next beat's, and shows only above 0. |
| `note` | `text`, `from?` | One line of text; with `from` (ms) it appears once the playhead gets there. |

Text is one line of plain text (titles 80 characters, notes 240, labels 40). Queries, e-mail addresses and opaque tokens are
removed from it, and the host's redaction rules apply, when the spec is read from a file or a plan.

## Matchers

A `count` or a chip's `match` is one of:

- `steps`: the recording's steps (not folded ones, not the stop step).
- `network:[METHOD ]pattern`: requests whose URL contains the pattern, optionally only for one method. `*` matches any run of characters. `network:failed` is every failed request and `network:*` every request.
- `console:pattern`: console entries whose message contains the pattern. A bare level (`error`, `warn`, `info`, `log`, `debug`) matches the level instead.

Matching is case-insensitive. A matcher that finds nothing counts 0; it is not an error.

A chip's `label` may use `#` for the count (`# failed`); without one it reads `<count> <matcher>`. `tone: "danger"` is the only tone and is meant for errors.

## Review summaries

A suite's review summary and a run's own summary lead the Overview, in full, before any block: "Review summary" for the suite and "This run" for the run. A summary alone makes the tab appear, so the tab shows when there is an authored spec or a summary and is hidden when there is neither. In compare mode each column shows its own run's summary.
