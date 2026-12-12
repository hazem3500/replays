import { readFile } from 'node:fs/promises';

import { formatProblem, lintStory } from '../shared/story.ts';
import { runEditCli } from './cli.ts';

/** invariant: matches parseStory in src/shared/story.ts; test/overview-story.test.ts parses every example line. */
export const STORY_SCHEMA = `story v1 (Overview v2): plain text, one block per line, no HTML

---                                   front matter, required
story: 1
title: <text>                         optional, at most 120 characters
follow: lyrics | none                 lyrics scrolls the current moment into view while playing
---
::verdict[pass|fail|partial|info] <one sentence>          at most one, at the top
::moment[<time>]{step=N tab=T filter=F id=I until=<time>} <title>
  <short sentences>                   belong to the moment above; \`code\`, **bold**, [text](#t=0:04.5) or [text](https://…)
  ::still[<time>] <caption>           a key frame from the recording's thumbnails
  ::action[<label>]{seek=<time> step=N tab=T filter=F do=note|play|pause}   a button the reader clicks
::note[<time>]{by=agent|person id=I} <sentence>
::counter{series=S agg=count|latest|max|sum|rate label="…" good=zero|nonzero}
::chart{series=S agg=… bucket=250ms label="…"}
::track{series="steps network.failed console.errors"}    up to 4 event lanes
:::when{from=<time> to=<time> step=N playing=true|false side=focused|compared|<run id>}
  <sentences, stills, actions>        shown only while true; the space stays reserved
:::

time     0:04.8  1:02.5  4.8s  4800ms
tab      network console performance context
filter   network: failed | slow | <text>;  console: error | warn | info | debug | <text>
series   events: steps network.requests network.failed console.errors console.warnings console.entries
         values: perf.fps perf.longtasks perf.interactions perf.layoutShifts perf.paints perf.cpu perf.memory panel.<id>
         events take count or rate; values also take latest, max or sum
inline   {{currentTime}} {{remaining}} {{duration}} {{playing}} {{focusedSide}} {{currentStep.index|label|id}}
limits   32 KiB, 80 blocks, 400 characters a line, 160 a sentence

A series the recording did not capture renders as "Not recorded", never as a made-up line.`;

const USAGE = `usage: replays overview <command>

  schema                       print the story grammar
  lint <story.md>...           check stories; prints file:line:column problems, exits 1 on errors
  add <id|link> --at <time> <text>   add a note at that time to a replay's story (same as \`edit <id> story note\`)

Push a whole story with \`replays edit <id> story push <story.md>\`; the guide is skills/replays-overview/SKILL.md.`;

async function lint(files: string[]) {
  if (!files.length) throw new Error(USAGE);
  let failed = false;
  for (const file of files) {
    const source = file === '-' ? await readStdin() : await readFile(file, 'utf8');
    const problems = lintStory(source);
    for (const problem of problems) process.stdout.write(`${formatProblem(file, problem)}\n`);
    if (problems.some((problem) => problem.severity === 'error')) failed = true;
    else if (!problems.length) process.stdout.write(`${file}: ok\n`);
  }
  if (failed) process.exitCode = 1;
}

async function readStdin() {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

/** `replays overview schema | lint | add`: the authoring kit for agents writing a replay's story. */
export async function runOverviewCli(argv: string[], env: NodeJS.ProcessEnv) {
  const [command, ...rest] = argv;
  try {
    if (command === 'schema') process.stdout.write(`${STORY_SCHEMA}\n`);
    else if (command === 'lint') await lint(rest);
    else if (command === 'add') {
      const [target, ...tail] = rest;
      if (!target) throw new Error(USAGE);
      await runEditCli([target, 'story', 'note', ...tail], env);
    } else {
      process.stdout.write(`${USAGE}\n`);
      if (command && command !== 'help' && command !== '--help') process.exitCode = 2;
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}
