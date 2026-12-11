import { describe, expect, it } from 'vitest';

import { groupTone, railGroups } from '../src/client/suite/rail-groups.ts';

const run = (label: string, group?: string) => ({ label, ...(group ? { group } : {}) });
const labels = (runs: readonly { label: string }[]) => runs.map((entry) => entry.label);

describe('slim rail groups', () => {
  it('has no groups for a suite whose runs carry none', () => {
    expect(railGroups([run('Sign in'), run('Checkout')])).toEqual([]);
  });

  it('puts consecutive runs of one flow under one group, then the ungrouped under Other runs', () => {
    const groups = railGroups([run('a', 'Timer'), run('b', 'Timer'), run('c', 'Calendar'), run('d')]);
    expect(groups.map((group) => [group.name, labels(group.runs)])).toEqual([
      ['Timer', ['a', 'b']],
      ['Calendar', ['c']],
      ['Other runs', ['d']],
    ]);
  });

  it('numbers runs within their own group when their initials collide', () => {
    const groups = railGroups([run('#9926: start', 'Timer'), run('#9926: stop', 'Timer'), run('#9926: drag', 'Calendar')]);
    expect(groups.map((group) => group.marks)).toEqual([['1', '2'], ['D']]);
  });

  it('never marks a run by the prefix every run in the suite shares', () => {
    const groups = railGroups([run('#9926: start', 'Timer'), run('#9926: smoke')]);
    expect(groups.map((group) => group.marks)).toEqual([['S'], ['S']]);
  });

  it('marks each group by its initial', () => {
    expect(railGroups([run('a', 'Timer'), run('b', 'Calendar')]).map((group) => group.mark)).toEqual(['T', 'C']);
  });
});

describe('group status', () => {
  it('shows the most urgent tone of its runs', () => {
    expect(groupTone(['passed', 'running', 'failed'])).toBe('failed');
    expect(groupTone(['passed', 'waiting', 'running'])).toBe('running');
  });

  it('shows passed when every run passed', () => {
    expect(groupTone(['passed', 'passed'])).toBe('passed');
  });
});
