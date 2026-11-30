// Unit tests for a squad’s weekly raid progress threshold.

import { mondayOf, toLocalDateString } from '@/utils/dates';
import { raidCalendarDay, raidProgress } from '@/game/raid';

describe('raidProgress', () => {
  it('reaching the target of 40 marks the raid reached', () => {
    expect(raidProgress(40, 40).reached).toBe(true);
  });

  it('below the target is not reached', () => {
    expect(raidProgress(39, 40).reached).toBe(false);
  });

  it('requires a positive target', () => {
    expect(raidProgress(0, 0).reached).toBe(false);
  });
});

describe('the shared raid week', () => {
  it.each([
    ['2026-11-30T05:59:59Z', '2026-11-23'],
    ['2026-11-30T06:00:00Z', '2026-11-30'],
    ['2026-06-01T04:59:59Z', '2026-05-25'],
    ['2026-06-01T05:00:00Z', '2026-06-01'],
  ])('resolves %s against the Austin Monday cutoff', (instant, monday) => {
    expect(toLocalDateString(mondayOf(raidCalendarDay(new Date(instant))))).toBe(monday);
  });
});
