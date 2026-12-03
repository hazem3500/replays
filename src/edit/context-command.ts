import { readContextFile } from '../capture/context.ts';
import type { ParsedArgs } from './args.ts';
import type { ContextRead } from './client.ts';
import { messageOf, usageError } from './errors.ts';
import { type EditOutput, only, positionals, type Session } from './session.ts';

const USAGE = 'context show | set <context.json> | merge <patch.json> | clear';

async function contextFile(path: string | undefined) {
  if (path === undefined) throw usageError(`usage: replays edit <id> ${USAGE}`);
  try {
    return await readContextFile(path);
  } catch (error) {
    throw usageError(`could not read ${path} as a context file: ${messageOf(error)}`);
  }
}

function output(session: Session, action: string, headline: string, read: ContextRead): EditOutput {
  const { client } = session;
  return {
    json: { success: true, id: client.id, link: client.link, action, context: read.context, edited: read.edited },
    text: (term) =>
      [
        action === 'show' ? term.bold('Context') : term.ok(headline),
        ...(read.context
          ? JSON.stringify(read.context, null, 2)
              .split('\n')
              .map((line) => `  ${line}`)
          : [term.dim('  none')]),
        ...(read.edited ? [term.dim(`  changed by ${read.edited.by} at ${read.edited.at}`)] : []),
        `  ${term.dim('Viewer')}  ${term.link(client.link)}`,
      ].join('\n'),
  };
}

/** `replays edit <id> context ...`: what the viewer's Context tab shows, changed after upload. */
export async function context(session: Session, args: ParsedArgs): Promise<EditOutput> {
  only(args, [], 'context');
  const [action, file] = positionals(args, { min: 1, max: 2 }, USAGE);
  const { client } = session;
  if (file !== undefined && action !== 'set' && action !== 'merge') throw usageError(`usage: replays edit <id> ${USAGE}`);
  switch (action ?? '') {
    case 'show':
      return output(session, 'show', '', await client.context());
    case 'set':
      return output(session, 'set', 'Context replaced', await client.context({ method: 'PUT', body: await contextFile(file) }));
    case 'merge':
      return output(session, 'merge', 'Context updated', await client.context({ method: 'PATCH', body: await contextFile(file) }));
    case 'clear':
      return output(session, 'clear', 'Context cleared: the Context tab shows nothing', await client.context({ method: 'DELETE' }));
    default:
      throw usageError(`unknown context command "${action}"; usage: replays edit <id> ${USAGE}`);
  }
}
