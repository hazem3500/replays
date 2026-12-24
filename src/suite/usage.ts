import { PRODUCT_SLUG } from '../shared/brand.ts';

export const SUITE_USAGE = `usage: ${PRODUCT_SLUG} suite <command> [options]

Review suites group the recordings of one review: a suite has runs, each run has a status and one replay.

  suite create --id <id> --title <text> [--profile <id>] [--source <p:ref>] [--person <role:email>]... [--summary <text|@file>]
                           [--baseline <target>]
                           register a suite (the same suite again is fine); prints <server>/s/<id>
  suite list [--mine] [--limit <n>]        the newest suites; --mine keeps those you are named on
  suite show <id>          the suite's runs with status, replay link, duration and summary; a grouped suite lists them
                           by group, and a compared group by target, with the baseline and each measured time
  suite summary <id> <text|@file>          set the suite's summary (text, at most 4000 characters)
  suite run add <suite> --run <id> --title <text> [--status running] [--summary <text|@file>]
                           [--focus <panel:pattern # note|@file>]... [--overview @file] [--group <name>] [--target <name>] [--measure <step label>]
  suite run set <suite> <run> [--status passed|failed] [--summary <text|@file>] [--focus <spec|@file|none>]...
                           [--overview <@file|none>]
                           [--group <name>] [--target <name>] [--measure <step label>]
  suite run summary <suite> <run> <text|@file>
  suite record --plan <file> [--upload] [--only <run>]... [--dry-run] [--output <dir>]
                           record every run of a plan and finish each run: see below

Grouping, without a plan file: --group <name> is a section in the sidebar (at most 80 characters); with --target or
--measure the group's runs are compared. --target is what the run ran against such as main or #6879 (at most 40),
--measure the label of the step whose completion is the run's headline time (the CLI stores the label; the measured
time itself is only filled in by suite record), and suite create --baseline the target the others are compared to. A
group is compared when its runs name more than one target or any has a measure; runs with the same group and target
are then samples. Leaving a flag out on run set keeps what the run has.

Focus markers point the reviewer at what matters in a run's recording: --focus 'network:POST /api/v9/timer # starts
the timer', 'console:Uncaught TypeError' or 'performance:Long task'. The pattern is case-insensitive text the row
contains (* matches anything; a network pattern may start with the HTTP method); the note after " # " is shown beside
the row. The viewer accents matching rows, adds a Focus filter and marks them on the seek bar. Repeat --focus for
more (at most 20); --focus @file reads a JSON list or one spec per line. On run set, --focus replaces the markers and
--focus none clears them.

The Overview tab tells the recording's story from the replay itself; --overview @file replaces that with your own: a JSON
spec of verdict, scorecard, guide, scenarios, stat, beats and note blocks (see docs/formats/overview.md). On run set,
--overview none removes it (and the Overview tab). Make the number your verdict is about a counted stat with
"headline": true (and "fromStep" or "from" where the comparison starts), so it is watched as it happens; add a
failure count only when failures are what changed.

Run lifecycle: running, then passed or failed. A finished run keeps its status and cannot be changed
(register a new run id instead); a suite's title, source and profile are fixed once it exists.

A summary is text, never HTML, and may use a Markdown subset: paragraphs, - and 1. lists, ## and ### headings, **bold**, *italic*,
inline code, fenced code blocks, > quotes and http(s) links (also bare URLs). Result: Pass|Fail|Partial (note) shows as a badge.

suite record reads a plan (docs/formats/suite-plan.schema.json, example in sample/suite-plan.json) with the suite's
id, title, profile, source, people and summary plus runs { id, title, url, steps, viewport?, expect?, summary?, focus?, overview? }.
Per run it registers the run as running, records it with the capture steps, uploads the replay to the run and marks it
passed, or failed when the recording throws, a step fails or an expectation (noConsoleErrors, noFailedRequests,
maxDurationMs) does not hold. A failed run does not stop the next one. Without --upload nothing is sent: the
recordings are kept under --output (default replays-suites/<suite>/<run>) and the plan is checked end to end.
A recording whose upload failed stays on disk and its run stays running; finish it with
  ${PRODUCT_SLUG} suite record --plan <file> --upload --only <run>
which uploads the kept recording (--rerecord discards it and captures again).

Options for record: --upload  --only <run> (repeatable)  --dry-run  --output <dir>  --rerecord  --driver <name>
  --video  --headed  --network <mode>  --config <file>  --context-file <file>  --step-pause <ms>  --tag <tag>
  --no-performance
Connection options (all commands): --server <name>  --upload-url <url>  --header-file <file>
Every command accepts --json: one object on stdout, {"success":true,...}; failures are {"success":false,"error","hint"} on stderr.`;
