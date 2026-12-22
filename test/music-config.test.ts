import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { loadConfig } from '../src/config/index.ts';
import { loadSettings } from '../src/server/config.ts';
import { renderMusicFor } from '../src/server/music-config.ts';

const track = { id: 'calm', title: 'Calm morning', file: 'calm.mp3', license: 'CC0 1.0' };

async function library(files: string[] = ['calm.mp3', 'bright.wav']) {
  const dir = await mkdtemp(join(tmpdir(), 'replays-music-'));
  for (const file of files) await writeFile(join(dir, file), 'not really audio');
  return dir;
}

/** Settings from a config file holding `music` as written, checked or not: the way a host's own file reaches the server. */
async function settings(music: unknown, cwd: string) {
  const file = join(cwd, 'replays.config.json');
  await writeFile(file, JSON.stringify({ music }));
  const loaded = await loadConfig({ env: { REPLAYS_CONFIG: file }, cwd });
  return loadSettings({}, loaded.file, cwd);
}

describe('music config', () => {
  it('is off without a music block or without tracks', async () => {
    const cwd = await library();
    expect((await loadSettings({}, {}, cwd)).music.tracks).toEqual([]);
    expect((await settings({ tracks: [] }, cwd)).music.tracks).toEqual([]);
  });

  it('lists a checked track with its absolute file and content type', async () => {
    const cwd = await library();
    const music = (
      await settings({ tracks: [{ ...track, artist: 'Ada', durationMs: 90_000, licenseUrl: 'https://example.com/cc0' }] }, cwd)
    ).music;
    expect(music.tracks).toEqual([
      {
        id: 'calm',
        title: 'Calm morning',
        artist: 'Ada',
        durationMs: 90_000,
        license: 'CC0 1.0',
        licenseUrl: 'https://example.com/cc0',
        file: join(cwd, 'calm.mp3'),
        contentType: 'audio/mpeg',
      },
    ]);
  });

  it('accepts every supported audio extension', async () => {
    const files = ['a.mp3', 'a.m4a', 'a.aac', 'a.ogg', 'a.oga', 'a.opus', 'a.wav', 'a.flac'];
    const cwd = await library(files);
    const tracks = files.map((file, index) => ({ ...track, id: `t${index}`, file }));
    expect((await settings({ tracks }, cwd)).music.tracks).toHaveLength(files.length);
  });

  it('refuses a track without a licence and says why it is required', async () => {
    const cwd = await library();
    const { license: _license, ...unlicensed } = track;
    await expect(settings({ tracks: [unlicensed] }, cwd)).rejects.toThrow(/music\.tracks\[0\]\.license.*licence you hold/);
    await expect(settings({ tracks: [{ ...track, license: '  ' }] }, cwd)).rejects.toThrow(/license/);
  });

  it('refuses a licence longer than 120 characters', async () => {
    await expect(settings({ tracks: [{ ...track, license: 'x'.repeat(121) }] }, await library())).rejects.toThrow(/license.*120/);
  });

  it('refuses a duplicate id', async () => {
    const cwd = await library();
    await expect(settings({ tracks: [track, { ...track, file: 'bright.wav' }] }, cwd)).rejects.toThrow(
      /tracks\[1\]\.id "calm" is listed twice/,
    );
  });

  it('refuses ids that are not lowercase slugs', async () => {
    await expect(settings({ tracks: [{ ...track, id: 'Calm Morning' }] }, await library())).rejects.toThrow(/tracks\[0\]\.id/);
  });

  it('refuses a missing file and names it', async () => {
    const cwd = await library();
    await expect(settings({ tracks: [{ ...track, file: 'gone.mp3' }] }, cwd)).rejects.toThrow(
      /tracks\[0\]\.file .*gone\.mp3.* does not exist/,
    );
  });

  it('refuses an extension that is not audio', async () => {
    const cwd = await library(['notes.txt']);
    await expect(settings({ tracks: [{ ...track, file: 'notes.txt' }] }, cwd)).rejects.toThrow(/tracks\[0\]\.file must be one of \.mp3/);
  });
});

describe('music config: what it refuses and where files resolve', () => {
  it('refuses unknown keys on the block and on a track', async () => {
    const cwd = await library();
    await expect(settings({ tracks: [track], shuffle: true }, cwd)).rejects.toThrow(/music has unknown keys: shuffle/);
    await expect(settings({ tracks: [{ ...track, bpm: 90 }] }, cwd)).rejects.toThrow(/tracks\[0\] has unknown keys: bpm/);
  });

  it('refuses a bad title, licence link, artist, duration and list', async () => {
    const cwd = await library();
    await expect(settings({ tracks: [{ ...track, title: '' }] }, cwd)).rejects.toThrow(/title/);
    await expect(settings({ tracks: [{ ...track, title: 'x'.repeat(81) }] }, cwd)).rejects.toThrow(/title/);
    await expect(settings({ tracks: [{ ...track, licenseUrl: 'javascript:alert(1)' }] }, cwd)).rejects.toThrow(
      /licenseUrl must be an http\(s\) URL/,
    );
    await expect(settings({ tracks: [{ ...track, artist: 'x'.repeat(81) }] }, cwd)).rejects.toThrow(/artist/);
    await expect(settings({ tracks: [{ ...track, durationMs: 0 }] }, cwd)).rejects.toThrow(/durationMs/);
    await expect(settings({ tracks: 'calm.mp3' }, cwd)).rejects.toThrow(/music\.tracks must be a list/);
    await expect(settings('calm.mp3', cwd)).rejects.toThrow(/music must be an object/);
  });

  it('refuses more tracks than the picker lists', async () => {
    const cwd = await library();
    const tracks = Array.from({ length: 101 }, (_, index) => ({ ...track, id: `t${index}` }));
    await expect(settings({ tracks }, cwd)).rejects.toThrow(/at most 100 tracks/);
  });

  it('resolves files against the config file directory for a JSON config, wherever the server starts', async () => {
    const root = await mkdtemp(join(tmpdir(), 'replays-music-config-'));
    await mkdir(join(root, 'conf', 'audio'), { recursive: true });
    await writeFile(join(root, 'conf', 'audio', 'calm.mp3'), 'x');
    await writeFile(
      join(root, 'conf', 'replays.config.json'),
      JSON.stringify({ music: { tracks: [{ ...track, file: './audio/calm.mp3' }] } }),
    );
    const elsewhere = await mkdtemp(join(tmpdir(), 'replays-music-cwd-'));
    const loaded = await loadConfig({ env: { REPLAYS_CONFIG: join(root, 'conf', 'replays.config.json') }, cwd: elsewhere });
    expect((await loadSettings({}, loaded.file, elsewhere)).music.tracks[0]?.file).toBe(join(root, 'conf', 'audio', 'calm.mp3'));
  });

  it('resolves files against the config file directory for a script config too', async () => {
    const root = await mkdtemp(join(tmpdir(), 'replays-music-script-'));
    await writeFile(join(root, 'calm.mp3'), 'x');
    await writeFile(
      join(root, 'replays.config.mjs'),
      `export default { music: { tracks: [${JSON.stringify({ ...track, file: 'calm.mp3' })}] } };\n`,
    );
    const loaded = await loadConfig({ env: {}, cwd: root });
    expect(loaded.file.music?.tracks?.[0]?.file).toBe(join(root, 'calm.mp3'));
  });
});

const quiet = () => {};

describe('the track an export uses', () => {
  const files = {
    tracks: [{ id: 'calm', title: 'Calm', license: 'CC0 1.0', file: '/music/calm.mp3', contentType: 'audio/mpeg' }],
  };

  it('is the library file at the entry volume, the default one without it', () => {
    expect(renderMusicFor(files, { music: { track: 'calm', volume: 0.2 } }, quiet)).toEqual({ file: '/music/calm.mp3', volume: 0.2 });
    expect(renderMusicFor(files, { music: { track: 'calm' } }, quiet)).toEqual({ file: '/music/calm.mp3', volume: 0.4 });
  });

  it('is nothing, with one log line, for a track the library no longer has', () => {
    const lines: string[] = [];
    expect(renderMusicFor(files, { music: { track: 'gone' } }, (line) => lines.push(line))).toBeUndefined();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"gone"');
  });

  it('is nothing for edits without music', () => {
    expect(renderMusicFor(files, {}, quiet)).toBeUndefined();
  });
});
