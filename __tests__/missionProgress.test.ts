// Unit tests for src/game/missionProgress.ts (docs/04 §2 counting rules).

import { countQualifyingEntries, hasReachedTarget } from '@/game/missionProgress';

describe('countQualifyingEntries', () => {
  it('a base mission counts every entry, regardless of when it was created', () => {
    const mission = { source: 'base' as const, createdAt: '2026-11-20T00:00:00Z', targetCount: 10 };
    const entries = ['2026-01-01T00:00:00Z', '2026-11-19T00:00:00Z', '2026-11-25T00:00:00Z'];
    expect(countQualifyingEntries(mission, entries)).toBe(3);
  });

  it('a recommended mission only counts entries created at/after the mission itself', () => {
    const mission = { source: 'recommended' as const, createdAt: '2026-11-20T00:00:00Z', targetCount: 2 };
    const entries = [
      '2026-11-19T23:59:59Z', // before — doesn't count
      '2026-11-20T00:00:00Z', // exactly at — counts
      '2026-11-21T00:00:00Z', // after — counts
    ];
    expect(countQualifyingEntries(mission, entries)).toBe(2);
  });
});

describe('hasReachedTarget', () => {
  it('is false below target and true once the count reaches it', () => {
    const mission = { source: 'base' as const, createdAt: '2026-11-20T00:00:00Z', targetCount: 3 };
    expect(hasReachedTarget(mission, ['a', 'b'])).toBe(false);
    expect(hasReachedTarget(mission, ['a', 'b', 'c'])).toBe(true);
    expect(hasReachedTarget(mission, ['a', 'b', 'c', 'd'])).toBe(true);
  });
});
