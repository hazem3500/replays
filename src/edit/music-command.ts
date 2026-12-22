import type { Terminal } from '../capture/terminal.ts';
import type { MusicTrack } from '../shared/music.ts';
import type { ParsedArgs } from './args.ts';
import { EditError, must, usageError } from './errors.ts';
import * as ops from './ops.ts';
import { type EditOutput, mutate, only, positionals, type Session } from './session.ts';
import { formatTime } from './time.ts';

const USAGE = 'music set <track> [--volume 40%]  |  music rm  |  music list';

async function tracksOf(session: Session): Promise<MusicTrack[]> {
  const tracks = await session.client.musicTracks();
  if (!tracks?.length)
    throw new EditError(
      `${session.client.server} has no background music library; the server owner lists tracks under music.tracks in its config`,
    );
  return tracks;
}

const row = (track: MusicTrack) =>
  [
    track.id,
    track.title + (track.artist ? ` (${track.artist})` : ''),
    track.durationMs ? formatTime(track.durationMs) : '-',
    track.license,
  ].join('  ');

function list(session: Session, tracks: readonly MusicTrack[]): EditOutput {
  return {
    json: { success: true, id: session.client.id, link: session.client.link, tracks },
    text: (term: Terminal) =>
      [term.bold('Music tracks'), term.dim('  id  title  length  licence'), ...tracks.map((track) => `  ${row(track)}`)].join('\n'),
  };
}

/** `replays edit <id> music set|rm|list`: the one background track laid under the finished video. */
export async function music(session: Session, args: ParsedArgs): Promise<EditOutput> {
  const [action, track] = args.positionals;
  if (action === 'list') {
    only(args, [], 'music list');
    positionals(args, { min: 1, max: 1 }, USAGE);
    return list(session, await tracksOf(session));
  }
  if (action === 'rm') {
    only(args, [], 'music rm');
    positionals(args, { min: 1, max: 1 }, USAGE);
    return mutate(session, 'music rm', 'Removed the background music', (edits) => ops.setMusic(edits, undefined));
  }
  if (action !== 'set') throw usageError(`usage: replays edit <id> ${USAGE}`);
  only(args, ['volume'], 'music set');
  positionals(args, { min: 2, max: 2 }, USAGE);
  const volume = args.values.volume === undefined ? undefined : ops.parseVolume(args.values.volume);
  const tracks = await tracksOf(session);
  const id = must(track);
  if (!tracks.some((candidate) => candidate.id === id))
    throw usageError(`the server has no music track "${id}"; its tracks are: ${tracks.map((candidate) => candidate.id).join(', ')}`);
  return mutate(session, 'music set', `Set the background music to ${id}`, (edits) => {
    const kept = edits.music?.volume;
    const next = volume ?? kept;
    return ops.setMusic(edits, { track: id, ...(next === undefined ? {} : { volume: next }) });
  });
}
