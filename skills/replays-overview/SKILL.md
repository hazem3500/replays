---
name: replays-overview
description: Write the Overview story for a replay so a reviewer understands the run in ten seconds. Use after recording a replay or a suite run, when asked to explain a run, or to add a note at a moment.
---

# Writing a replay's Overview story

The Overview tab reads a short text file beside the replay: a verdict, then moments on the timeline, each one pointing
at the tab and filter that proves it. The viewer turns it into a timeline that follows the playhead, with key frames,
live counters and charts. You write facts you can see in the recording; the viewer does the rest.

## Steps

1. Read the run: `replays edit <id> inspect` (steps, network, console, timings). Note the failing request, the console
   error and the step where it happens. Read the times off the recording; never guess one.
2. Start from what the viewer already builds: `replays edit <id> story pull -o story.md`. With no story saved it prints
   nothing; then write one from the template below.
3. Write the story. Keep each sentence under 160 characters and the whole story under 12 moments.
4. Check it: `replays overview lint story.md`. Fix every `file:line:column: error`; warnings are advice.
5. Save it: `replays edit <id> story push story.md`. A 409 means someone saved first or a person changed a block you
   rewrote: pull again, keep their blocks as they are, and push your change on top.
6. One remark at one time, without touching the rest: `replays overview add <id> --at 0:07.2 "..."`.

Grammar: `replays overview schema`. Example: `sample/demo-shop.story.md`.

## Template

```text
---
story: 1
title: <what the run did, in a few words>
---
::verdict[pass|fail|partial|info] <the answer in one sentence>

::counter{series=network.failed agg=count label="Failed requests" good=zero}
::counter{series=console.errors agg=count label="Console errors" good=zero}
::track{series="steps network.failed console.errors"}

::moment[0:00.0]{step=0} <what the page did first>
::moment[0:07.1]{step=14 tab=network filter=failed} <where it goes wrong>
<the request and its status, in code: `GET /api/x` answered 404.>
::still[0:07.3] <what the screen shows>
::action[Show the console error]{seek=0:07.2 tab=console filter=error}

::chart{series=network.requests agg=count bucket=250ms label="Requests over time"}
```

## Rules

- Lead with the verdict. One moment per thing a reviewer should look at, in time order, each with `step=` when a step
  starts there and `tab=`/`filter=` when a tab proves it (`filter=failed` on network, `filter=error` on console).
- Use only series the run captured. A chart on a series it lacks shows "Not recorded"; that is honest, but do not lead
  with one.
- Bindings (`{{currentTime}}`, `{{currentStep.label}}`) and `:::when{from to}` make the text react to playback. Use
  them for a line that only matters near one moment; the space stays reserved, so nothing jumps.
- No HTML, no scripts, no links except `#t=0:04.5` seeks and `https://` pages. Keep secrets, tokens and e-mail
  addresses out; the server redacts what it recognises, not everything.
- Never change a block a person wrote or edited (a `::note{by=person}` or anything the server reports as pinned).
