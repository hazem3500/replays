import { afterEach, describe, expect, it } from 'vitest';

import { listEdits } from '../src/edit/describe.ts';
import { boot, closeServers } from './edit-cli-harness.ts';

describe('replays edit music', () => {
  afterEach(closeServers);

  it('lists the server tracks with their length and licence, never a file', async () => {
    const { run } = await boot({ music: true });
    const listed = await run(['music', 'list', '--json']);
    expect(listed).toMatchObject({ success: true, id: 'edit-me' });
    expect(listed.tracks).toEqual([
      { id: 'calm', title: 'Calm morning', artist: 'Ada', durationMs: 95_000, license: 'CC0 1.0' },
      { id: 'bright', title: 'Bright start', license: 'CC BY 4.0' },
    ]);
  });

  it('sets a track, saving it in the edit list', async () => {
    const { run, store } = await boot({ music: true });
    const set = await run(['music', 'set', 'calm', '--json']);
    expect(set).toMatchObject({ success: true, action: 'music set', changed: true, revision: 1 });
    expect((await store.readEdits('edit-me')).edits.music).toEqual({ track: 'calm' });
  });

  it('takes the volume as a fraction or a percentage', async () => {
    const { run, store } = await boot({ music: true });
    await run(['music', 'set', 'calm', '--volume', '0.25']);
    expect((await store.readEdits('edit-me')).edits.music).toEqual({ track: 'calm', volume: 0.25 });
    await run(['music', 'set', 'calm', '--volume', '60%']);
    expect((await store.readEdits('edit-me')).edits.music).toEqual({ track: 'calm', volume: 0.6 });
  });

  it('refuses a volume it cannot read or that is out of range', async () => {
    const { run } = await boot({ music: true });
    for (const volume of ['loud', '40', '101%', '-1'])
      await expect(run(['music', 'set', 'calm', '--volume', volume])).rejects.toMatchObject({ exitCode: 2 });
  });

  it('keeps the volume when only the track changes', async () => {
    const { run, store } = await boot({ music: true });
    await run(['music', 'set', 'calm', '--volume', '20%']);
    await run(['music', 'set', 'bright']);
    expect((await store.readEdits('edit-me')).edits.music).toEqual({ track: 'bright', volume: 0.2 });
  });

  it('refuses a track the server does not list and prints the ids it does', async () => {
    const { run, store } = await boot({ music: true });
    await expect(run(['music', 'set', 'jazz'])).rejects.toThrow(/no music track "jazz"; its tracks are: calm, bright/);
    expect((await store.readEdits('edit-me')).edits.music).toBeUndefined();
  });
});

describe('replays edit music: removing, showing and refusing', () => {
  afterEach(closeServers);

  it('removes the music and leaves the rest of the list alone', async () => {
    const { run, store } = await boot({ music: true });
    await run(['cut', '--from', '2s', '--to', '4s']);
    await run(['music', 'set', 'calm']);
    const removed = await run(['music', 'rm', '--json']);
    expect(removed).toMatchObject({ success: true, action: 'music rm', changed: true });
    const { edits } = await store.readEdits('edit-me');
    expect(edits.music).toBeUndefined();
    expect(edits.cuts).toHaveLength(1);
  });

  it('says nothing changed when there was no music to remove', async () => {
    const { run } = await boot({ music: true });
    expect(await run(['music', 'rm', '--json'])).toMatchObject({ changed: false });
  });

  it('shows the music in the edit list with its volume', async () => {
    const { run } = await boot({ music: true });
    await run(['music', 'set', 'calm', '--volume', '25%']);
    const shown = await run(['show', '--json']);
    expect(shown.edits).toMatchObject({ music: { track: 'calm', volume: 0.25 } });
  });

  it('describes a music change among the changes of a save', async () => {
    const { run } = await boot({ music: true });
    expect(await run(['music', 'set', 'calm', '--json'])).toMatchObject({
      changes: { changed: ['music none → calm at 40% volume'] },
    });
    expect(await run(['music', 'set', 'bright', '--volume', '10%'])).toMatchObject({
      changes: { changed: ['music calm at 40% volume → bright at 10% volume'] },
    });
  });

  it('explains a server without a library when listing or setting', async () => {
    const { run } = await boot();
    await expect(run(['music', 'list'])).rejects.toThrow(/no background music library/);
    await expect(run(['music', 'set', 'calm'])).rejects.toThrow(/no background music library/);
  });

  it('refuses a missing or unknown subcommand and stray options', async () => {
    const { run } = await boot({ music: true });
    await expect(run(['music'])).rejects.toMatchObject({ exitCode: 2 });
    await expect(run(['music', 'play'])).rejects.toMatchObject({ exitCode: 2 });
    await expect(run(['music', 'rm', '--volume', '1'])).rejects.toMatchObject({ exitCode: 2 });
    await expect(run(['music', 'set'])).rejects.toMatchObject({ exitCode: 2 });
  });

  it('lists the music in the printed edit list, next to the other edits', () => {
    expect(listEdits({ version: 1, cuts: [], music: { track: 'calm', volume: 0.25 } })).toEqual(['music: calm at 25% volume']);
    expect(listEdits({ version: 1, cuts: [] })).toEqual(['no edits yet']);
  });
});
