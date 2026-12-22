import { access, constants, stat } from 'node:fs/promises';
import { extname, resolve } from 'node:path';

import { MAX_MUSIC_TRACKS, MUSIC_TRACK_ID, type MusicTrack, musicVolume, type ReplayMusic } from '../shared/music.ts';
import type { RenderMusic } from './media/music-args.ts';

/** One track as the config file lists it (`music.tracks`); `file` is relative to the config file's directory. */
export interface MusicTrackConfig {
  id: string;
  title: string;
  /** The recording on this server's disk. The package ships none; the host provides its own. */
  file: string;
  /** The licence the host holds the recording under, e.g. "CC0 1.0". Required. */
  license: string;
  licenseUrl?: string;
  artist?: string;
  durationMs?: number;
}

/** The config file's `music` block. No tracks means the feature is off. */
export interface MusicConfig {
  tracks?: MusicTrackConfig[];
}

/** A checked track: what the API lists, plus where the bytes are. */
export interface MusicLibraryTrack extends MusicTrack {
  file: string;
  contentType: string;
}

/** The host's checked library, as `loadSettings` returns it. */
export interface MusicSettings {
  tracks: readonly MusicLibraryTrack[];
}

export const NO_MUSIC: MusicSettings = { tracks: [] };

/** What a track's extension says it is: the types ffmpeg decodes and a browser plays. */
export const MUSIC_CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
};

const TRACK_KEYS = new Set(['id', 'title', 'file', 'license', 'licenseUrl', 'artist', 'durationMs']);

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

interface TextRule {
  where: string;
  max: number;
  hint?: string;
}

function requiredText(value: unknown, { where, max, hint = '' }: TextRule): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new Error(`${where} must be text of 1 to ${max} characters${hint}`);
  return value;
}

function optionalText(value: unknown, { where, max }: TextRule): string | undefined {
  if (value === undefined) return;
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new Error(`${where} must be optional text of 1 to ${max} characters`);
  return value;
}

function trackId(value: unknown, where: string, seen: Set<string>): string {
  if (typeof value !== 'string' || !MUSIC_TRACK_ID.test(value))
    throw new Error(`${where}.id must be lowercase letters, digits and dashes (at most 64 characters)`);
  if (seen.has(value)) throw new Error(`${where}.id ${JSON.stringify(value)} is listed twice`);
  seen.add(value);
  return value;
}

function licenseLink(value: unknown, where: string): string | undefined {
  if (value === undefined) return;
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || !URL.canParse(value))
    throw new Error(`${where}.licenseUrl must be an http(s) URL`);
  return value;
}

function trackLength(value: unknown, where: string): number | undefined {
  if (value === undefined) return;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
    throw new Error(`${where}.durationMs must be a positive number of milliseconds`);
  return value;
}

function checkTrack(value: unknown, index: number, seen: Set<string>): MusicTrackConfig {
  const where = `the config file's music.tracks[${index}]`;
  if (!isFields(value)) throw new Error(`${where} must be an object`);
  const unknown = Object.keys(value).filter((key) => !TRACK_KEYS.has(key));
  if (unknown.length) throw new Error(`${where} has unknown keys: ${unknown.join(', ')}`);
  const id = trackId(value.id, where, seen);
  const title = requiredText(value.title, { where: `${where}.title`, max: 80 });
  const file = value.file;
  if (typeof file !== 'string' || !file.trim()) throw new Error(`${where}.file must be the path of an audio file`);
  const license = requiredText(value.license, {
    where: `${where}.license`,
    max: 120,
    hint: ' (record the licence you hold this recording under, e.g. "CC0 1.0"; every track needs one)',
  });
  const licenseUrl = licenseLink(value.licenseUrl, where);
  const artist = optionalText(value.artist, { where: `${where}.artist`, max: 80 });
  const durationMs = trackLength(value.durationMs, where);
  return {
    id,
    title,
    file,
    license,
    ...(licenseUrl ? { licenseUrl } : {}),
    ...(artist ? { artist } : {}),
    ...(durationMs === undefined ? {} : { durationMs }),
  };
}

/**
 * Makes each track's `file` absolute against `dir` (the config file's directory), leaving anything malformed for
 * `musicFromConfig` to name. The one place relative paths are resolved, for JSON and script configs alike.
 */
export function resolveMusicFiles<T extends { music?: MusicConfig }>(config: T, dir: string): T {
  const tracks = config.music?.tracks;
  if (!Array.isArray(tracks)) return config;
  const resolved = tracks.map((track) =>
    track && typeof track === 'object' && typeof track.file === 'string' && track.file.trim()
      ? { ...track, file: resolve(dir, track.file) }
      : track,
  );
  return { ...config, music: { ...config.music, tracks: resolved } };
}

/**
 * The config file's `music`, checked at startup: field shapes, a licence on every track, unique ids, and that every file
 * exists, is readable and has an audio extension. Relative files resolve against `cwd`. No tracks means the feature is off.
 */
export async function musicFromConfig(file: unknown, cwd = process.cwd()): Promise<MusicSettings> {
  if (file === undefined) return NO_MUSIC;
  if (!isFields(file)) throw new Error("the config file's music must be an object");
  const unknown = Object.keys(file).filter((key) => key !== 'tracks');
  if (unknown.length) throw new Error(`the config file's music has unknown keys: ${unknown.join(', ')}`);
  const tracks = file.tracks;
  if (tracks === undefined) return NO_MUSIC;
  if (!Array.isArray(tracks) || tracks.length > MAX_MUSIC_TRACKS)
    throw new Error(`the config file's music.tracks must be a list of at most ${MAX_MUSIC_TRACKS} tracks`);
  const seen = new Set<string>();
  const out: MusicLibraryTrack[] = [];
  for (const [index, value] of tracks.entries()) {
    const { file: path, ...track } = checkTrack(value, index, seen);
    const where = `the config file's music.tracks[${index}].file`;
    const contentType = MUSIC_CONTENT_TYPES[extname(path).toLowerCase()];
    if (!contentType)
      throw new Error(`${where} must be one of ${Object.keys(MUSIC_CONTENT_TYPES).join(' ')} (got ${JSON.stringify(path)})`);
    const absolute = resolve(cwd, path);
    const info = await stat(absolute).catch(() => null);
    if (!info?.isFile()) throw new Error(`${where} ${JSON.stringify(absolute)} does not exist`);
    await access(absolute, constants.R_OK).catch(() => {
      throw new Error(`${where} ${JSON.stringify(absolute)} is not readable`);
    });
    out.push({ ...track, file: absolute, contentType });
  }
  return { tracks: out };
}

/** A track of the library by id. */
export function findMusic(music: MusicSettings | undefined, id: string): MusicLibraryTrack | undefined {
  return music?.tracks.find((track) => track.id === id);
}

/** What `GET /api/music` lists: the tracks without their files. */
export function listMusic(music: MusicSettings | undefined): MusicTrack[] {
  return (music?.tracks ?? []).map(({ file: _file, contentType: _type, ...track }) => track);
}

/**
 * The track an export of `edits` lays under its video: the library's file at the entry's volume. A track the library no
 * longer has gives none (the export is silent, with one log line), as do edits without music.
 */
export function renderMusicFor(
  music: MusicSettings | undefined,
  edits: { music?: ReplayMusic } | undefined,
  log: (line: string) => void,
): RenderMusic | undefined {
  const entry = edits?.music;
  if (!entry?.track) return undefined;
  const track = findMusic(music, entry.track);
  if (!track) {
    log(`render: music track ${JSON.stringify(entry.track)} is not in the library; exporting without music`);
    return undefined;
  }
  return { file: track.file, volume: musicVolume(entry) };
}
