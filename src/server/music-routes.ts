import type { IncomingMessage, ServerResponse } from 'node:http';

import { MUSIC_TRACK_ID } from '../shared/music.ts';
import { JSON_TYPE, REVALIDATE } from './http/respond.ts';
import { sendGenerated, sendJson } from './http/send.ts';
import { serveFile } from './http/serve-file.ts';
import type { BetaFlags } from './beta.ts';
import { findMusic, listMusic, type MusicSettings } from './music-config.ts';

/** The library lists a track and the beta editor that picks one is on: the routes exist and `music` is true in `GET /api/config`. */
export function musicOn(music: MusicSettings | undefined, beta: BetaFlags | undefined): music is MusicSettings {
  return Boolean(beta?.editor) && (music?.tracks.length ?? 0) > 0;
}

const MUSIC_PATH = /^\/api\/music(?:\/([^/]+))?$/;

/**
 * `GET /api/music` lists the host's background tracks (`{ tracks }`, never their files); `GET|HEAD /api/music/<id>` serves a
 * track's audio with byte ranges, which browsers need to seek and loop it. Behind the auth adapter like the rest of the
 * app. Only mounted when `musicOn`; without it these paths are plain 404s. Returns false when `path` is not a music route.
 */
export async function handleMusicApi(request: IncomingMessage, response: ServerResponse, path: string, music: MusicSettings) {
  const match = MUSIC_PATH.exec(path);
  if (!match) return false;
  const method = request.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    sendJson(response, 405, { error: 'method not allowed' });
    return true;
  }
  const id = match[1];
  if (id === undefined) {
    await sendGenerated(request, response, JSON.stringify({ tracks: listMusic(music) }), JSON_TYPE);
    return true;
  }
  const track = MUSIC_TRACK_ID.test(id) ? findMusic(music, id) : undefined;
  const served =
    track &&
    (await serveFile(request, response, track.file, {
      cacheControl: REVALIDATE,
      contentType: track.contentType,
      etag: true,
      ranges: true,
    }));
  if (!served) sendJson(response, 404, { error: 'track not found' });
  return true;
}
