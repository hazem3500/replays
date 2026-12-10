import { readFile, writeFile } from 'node:fs/promises';

import { formatProblem, lintStory } from '../shared/story.ts';
import type { ParsedArgs } from './args.ts';
import type { StoryRead } from './client.ts';
import { messageOf, usageError } from './errors.ts';
import { type EditOutput, only, type Session } from './session.ts';
import { formatTime, parseTime } from './time.ts';

const USAGE = 'story show | pull [-o story.md] | push <story.md> [--rev N] | note --at <time> <text>';

function output(session: Session, action: string, headline: string, story: StoryRead | null, extra: string[] = []): EditOutput {
  const { client } = session;
  return {
    json: { success: true, id: client.id, link: client.link, action, story },
    text: (term) =>
      [
        headline ? term.ok(headline) : term.bold('Story'),
        ...extra,
        ...(story
          ? [term.dim(`  revision ${story.rev}${story.by ? `, last saved by ${story.by}` : ''}`)]
          : [term.dim('  none saved; the Overview tab builds one from steps, network and console')]),
        `  ${term.dim('Viewer')}  ${term.link(`${client.link}?tab=overview`)}`,
      ].join('\n'),
  };
}

async function readStory(path: string) {
  let source: string;
  try {
    source = await readFile(path, 'utf8');
  } catch (error) {
    throw usageError(`could not read ${path}: ${messageOf(error)}`);
  }
  const errors = lintStory(source).filter((problem) => problem.severity === 'error');
  if (errors.length)
    throw usageError(['the story has errors; nothing was sent', ...errors.map((problem) => formatProblem(path, problem))].join('\n'));
  return source;
}

/**
 * `replays edit <id> story ...`: the Overview story, read and written from the terminal. `push` saves against the
 * revision it read, so a teammate's newer save is never overwritten; blocks a person edited in the viewer stay pinned.
 */
export async function story(session: Session, args: ParsedArgs): Promise<EditOutput> {
  const [action, ...rest] = args.positionals;
  const { client } = session;
  switch (action ?? '') {
    case 'show': {
      only(args, [], 'story show');
      const read = await client.story();
      return {
        ...output(session, 'show', '', read),
        text: (term) => [read ? read.source.trimEnd() : '', output(session, 'show', '', read).text(term)].filter(Boolean).join('\n\n'),
      };
    }
    case 'pull': {
      only(args, ['output'], 'story pull');
      const read = await client.story();
      const file = args.values.output;
      if (!read) return output(session, 'pull', 'No story saved yet', null);
      if (!file) return { ...output(session, 'pull', '', read), text: () => read.source.trimEnd() };
      await writeFile(file, read.source);
      return output(session, 'pull', `Saved to ${file}`, read);
    }
    case 'push': {
      only(args, ['rev'], 'story push');
      const [file] = rest;
      if (!file || rest.length > 1) throw usageError(`usage: replays edit <id> ${USAGE}`);
      const source = await readStory(file);
      const rev = args.values.rev === undefined ? ((await client.story())?.rev ?? 0) : Number(args.values.rev);
      if (!Number.isInteger(rev) || rev < 0) throw usageError('--rev must be the whole revision number you pulled');
      return output(session, 'push', 'Story saved', await client.story({ source, rev }));
    }
    case 'note': {
      only(args, ['at'], 'story note');
      const text = rest.join(' ').trim();
      if (!text || args.values.at === undefined) throw usageError(`usage: replays edit <id> ${USAGE}`);
      const at = parseTime(args.values.at);
      return output(session, 'note', `Note added at ${formatTime(at)}`, await client.story({ note: { at, text } }), [`  ${text}`]);
    }
    default:
      throw usageError(`unknown story command "${action ?? ''}"; usage: replays edit <id> ${USAGE}`);
  }
}
