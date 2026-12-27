import { describe, expect, it } from 'vitest';

import { shortValues } from '../src/client/viewer/overview/glance/context.ts';

describe('differing context values on the Overview line', () => {
  it('keeps values that fit as they are', () => {
    expect(shortValues(['main', 'pr-10782', undefined])).toEqual(['main', 'pr-10782', undefined]);
  });

  it('keeps where two long addresses differ when they share a long start', () => {
    const [main, beta] = shortValues(['10782-web.pull.example.test/app?beta=on', '10782-web.pull.example.test/app?beta=off']);
    expect(main).toMatch(/beta=on$/);
    expect(beta).toMatch(/beta=off$/);
    expect(beta?.length).toBeLessThanOrEqual(28);
  });

  it('cuts in the middle, never the end, when the values differ from their first character', () => {
    const [main, change] = shortValues(['app.example.test/workspace/40927144', '10782-web.pull.example.test/workspace/40927144']);
    expect(main).toBe('app.example.test/workspace/40927144'.slice(0, 14) + '…' + 'app.example.test/workspace/40927144'.slice(-13));
    expect(change?.endsWith('40927144')).toBe(true);
  });

  it('keeps two long values apart when a third differs from them all from its first character', () => {
    const [, week, day] = shortValues(['main', 'feature/calendar-week-view-fix-header', 'feature/calendar-day-view-fix-header']);
    expect(week).not.toBe(day);
    expect(week).toContain('week');
    expect(day).toContain('day');
  });

  it('keeps two values apart when they split exactly where a plain middle cut would end', () => {
    const [one, two] = shortValues(['feature/FOCUS-1201-overview-fit', 'feature/FOCUS-2201-overview-fit']);
    expect(one).toContain('1201');
    expect(two).toContain('2201');
  });
});
