import { describe, expect, it } from 'vitest';

import { compareSearchParams, writeCompareSearch } from '@/compare/compare-search.ts';
import { hiddenAfter, hiddenReplayIds, playedRun, shownReplays, writeHiddenReplays } from '@/compare/visibility.ts';
import { CompareSession } from '@/compare/session.ts';
import { compareTiles } from '@/compare/tiles.ts';
import { replay } from './fixtures.ts';

const recordings = [{ id: 'main' }, { id: 'candidate' }, { id: 'other' }];

describe('comparison visibility', () => {
  it('shares a subset without changing layout, time or unrelated filters', () => {
    const search = writeHiddenReplays('?layout=grid&t=12.5&tab=network', ['main', 'other']);
    const routed = compareSearchParams(Object.fromEntries(new URLSearchParams(search)));
    expect(shownReplays(recordings, hiddenReplayIds(`?hidden=${routed.hidden}`))).toEqual([{ id: 'candidate' }]);
    const restored = writeHiddenReplays(search, []);
    expect(new URLSearchParams(restored).get('hidden')).toBeNull();
    expect(new URLSearchParams(restored).get('t')).toBe('12.5');
    expect(new URLSearchParams(restored).get('tab')).toBe('network');
    expect(writeCompareSearch(search, { with: ['candidate'], layout: 'spotlight' })).toContain('hidden=main,other');
  });

  it('ignores unknown names and keeps the first replay when the link hides everything', () => {
    expect(shownReplays(recordings, ['missing'])).toEqual(recordings);
    expect(shownReplays(recordings, ['main', 'candidate', 'other', 'missing'])).toEqual([{ id: 'main' }]);
    expect(shownReplays(recordings, hiddenReplayIds(''))).toEqual(recordings);
  });

  it('removes a hidden replay from the clock without replacing the players that stay or resetting speed and time', () => {
    const bundles = ['main', 'candidate', 'other'].map((id, index) => {
      const bundle = replay(id);
      bundle.steps = [];
      bundle.events.push({ type: 3, timestamp: 11000 + index * 10000 });
      bundle.meta.duration = 11000 + index * 10000;
      return bundle;
    });
    const tiles = compareTiles(bundles.map((bundle) => ({ id: bundle.meta.id, bundle })));
    const session = new CompareSession(tiles, 'candidate');
    const candidate = bundles.find((bundle) => bundle.meta.id === 'candidate');
    if (!candidate) throw new Error('Candidate fixture is missing');
    const keeper = { id: 'candidate', bundle: candidate };
    const original = session.controller(keeper);
    session.clock.setSpeed(2);
    session.clock.seek(5000);
    session.sync(shownReplays(tiles, ['other']));
    expect(session.clock.getSnapshot().duration).toBe(20000);
    expect(session.clock.getSnapshot().speed).toBe(2);
    expect(session.clock.getTime()).toBe(5000);
    expect(session.controller(keeper)).toBe(original);
    session.sync(tiles);
    expect(session.clock.getSnapshot().duration).toBe(30000);
    expect(session.clock.getTime()).toBe(5000);
  });

  it('keeps the playhead when hiding the focused replay in Single layout', () => {
    const candidate = replay('candidate');
    const bundles = [replay('main'), candidate];
    const tiles = compareTiles(bundles.map((bundle) => ({ id: bundle.meta.id, bundle })));
    const session = new CompareSession(tiles, 'main');
    session.clock.setScope('main');
    session.clock.seek(500);
    session.sync(shownReplays(tiles, ['main']), 'candidate');
    session.focus('candidate');
    expect(session.clock.getTime()).toBe(500);
    expect(session.clock.getSnapshot().duration).toBe(session.controller({ id: 'candidate', bundle: candidate }).duration);
  });

  it('keeps a requested run whose recording is gone instead of playing another one', () => {
    expect(playedRun('expired', [], recordings)).toBe('expired');
    expect(playedRun('expired', ['other'], recordings)).toBe('expired');
  });

  it('moves a hidden requested run to the first shown one', () => {
    expect(playedRun('main', ['main'], [{ id: 'candidate' }, { id: 'other' }])).toBe('candidate');
    expect(playedRun('main', ['main'], [{ id: 'main' }])).toBe('main');
    expect(playedRun(undefined, ['main'], recordings)).toBeUndefined();
  });

  it('keeps what another comparison group hides when this one hides or shows its own', () => {
    const second = [{ id: 'login-main' }, { id: 'login-candidate' }];
    expect(hiddenAfter(['checkout-candidate'], second, ['login-candidate'])).toEqual(['checkout-candidate', 'login-candidate']);
    expect(hiddenAfter(['checkout-candidate', 'login-candidate'], second, [])).toEqual(['checkout-candidate']);
  });
});
