import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { boot, closeServers } from './edit-cli-harness.ts';

describe('replays edit context', () => {
  afterEach(closeServers);

  it('shows, sets, merges and clears the context', async () => {
    const { run, dir, origin } = await boot();
    expect(await run(['context', 'show', '--json'])).toEqual({
      success: true,
      id: 'edit-me',
      link: `${origin}/r/edit-me`,
      action: 'show',
      context: null,
      edited: null,
    });

    const file = join(dir, 'context.json');
    await writeFile(file, JSON.stringify({ app: { name: 'Focus', environment: 'staging' }, fields: { suite: 'smoke' } }));
    const set = await run(['context', 'set', file, '--json']);
    expect(set).toMatchObject({ action: 'set', context: { version: 1, app: { name: 'Focus' } } });
    expect(set).toHaveProperty('edited.by');

    const patch = join(dir, 'patch.json');
    await writeFile(patch, JSON.stringify({ app: { environment: null }, sources: [{ provider: 'github', ref: 'acme/web#12' }] }));
    const merged = await run(['context', 'merge', patch, '--json']);
    expect(merged.context).toMatchObject({
      app: { name: 'Focus' },
      fields: { suite: 'smoke' },
      sources: [{ provider: 'github', url: 'https://github.com/acme/web/issues/12' }],
    });
    expect(merged.context).not.toHaveProperty('app.environment');

    expect(await run(['context', 'clear', '--json'])).toMatchObject({ action: 'clear', context: null });
    const shown = await run(['context', 'show', '--json']);
    expect(shown).toMatchObject({ context: null });
    expect(shown).toHaveProperty('edited.by');
  });

  it('explains bad input and turned-off editing in the usual style', async () => {
    const { run, dir } = await boot();
    await expect(run(['context'])).rejects.toThrow('usage: replays edit <id> context show');
    await expect(run(['context', 'set'])).rejects.toThrow('usage: replays edit <id> context');
    await expect(run(['context', 'show', 'extra.json'])).rejects.toThrow('usage: replays edit <id> context');
    await expect(run(['context', 'wipe'])).rejects.toThrow('unknown context command "wipe"');
    await expect(run(['context', 'set', join(dir, 'missing.json')])).rejects.toThrow('could not read');
    const bad = join(dir, 'bad.json');
    await writeFile(bad, JSON.stringify({ secret: true }));
    await expect(run(['context', 'set', bad])).rejects.toThrow(
      'the server refused the context: the context file has unsupported keys: secret',
    );

    const off = await boot({ beta: false });
    await expect(off.run(['context', 'clear'])).rejects.toThrow('has the replay editor turned off');
    expect(await off.run(['context', 'show', '--json'])).toMatchObject({ context: null });
    const disabled = await boot({ editing: false });
    await expect(disabled.run(['context', 'clear'])).rejects.toThrow('editing is turned off');
  });
});
