import { afterEach, describe, expect, it } from 'vitest';

import {
  causeSelector,
  clearLinkedFocus,
  getLinkedFocus,
  nearestAt,
  setLinkedFocus,
  subscribeLinkedFocus,
} from '../src/client/viewer/linked-focus.ts';

describe('linked focus', () => {
  afterEach(() => setLinkedFocus(null));

  it('notifies once per distinct focus', () => {
    let calls = 0;
    const off = subscribeLinkedFocus(() => calls++);
    setLinkedFocus({ at: 100, source: 'network', id: 'a' });
    setLinkedFocus({ at: 100, source: 'network', id: 'a' });
    setLinkedFocus({ at: 200, source: 'network', id: 'b' });
    off();
    expect(calls).toBe(2);
  });

  it('leaves another view’s focus alone on clear', () => {
    setLinkedFocus({ at: 100, source: 'scrubber' });
    clearLinkedFocus('network');
    expect(getLinkedFocus()?.source).toBe('scrubber');
    clearLinkedFocus('scrubber');
    expect(getLinkedFocus()).toBeNull();
  });

  it('finds the nearest moment within the window', () => {
    expect(nearestAt([0, 1000, 1300], 1200, 400)).toBe(2);
    expect(nearestAt([0, 1000], 2000, 400)).toBe(-1);
    expect(nearestAt([0], null, 400)).toBe(-1);
  });

  it('names the step that likely caused a moment', () => {
    const steps = [{ at: 0, selector: '#email' }, { at: 1000 }, { at: 2000, selector: '#pay' }];
    expect(causeSelector(steps, 2500)).toBe('#pay');
    expect(causeSelector(steps, 1500)).toBe('#email');
    expect(causeSelector(steps, 9000)).toBeUndefined();
  });
});
