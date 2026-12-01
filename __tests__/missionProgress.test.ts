// Unit tests for src/game/missionProgress.ts (docs/04 §2 counting rules).

import { applicationWorkRemaining, countQualifyingEntries, getLogProgress, hasReachedTarget } from '@/game/missionProgress';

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

describe('application mission tailoring progress', () => {
  const mission = { templateKey: 'S3_APPLICATIONS_10', source: 'base' as const, createdAt: '2026-11-20', targetCount: 10 };
  const entries = Array.from({ length: 10 }, () => ({ createdAt: '2026-11-21', tailoringNote: null as string | null }));

  it('counts older entries and skips whitespace notes when checking the reward', () => {
    const logged = [{ createdAt: '2026-11-01' }, ...entries.slice(1)];
    logged[1] = { ...entries[1], tailoringNote: 'Moved my SQL project higher.' };
    logged[2] = { ...entries[2], tailoringNote: 'Highlighted stakeholder interviews.' };
    logged[3] = { ...entries[3], tailoringNote: '  ' };
    expect(getLogProgress(mission, logged)).toEqual({ count: 10, tailored: 2, reachedTarget: false });
  });

  it('requires ten applications as well as three notes and accepts notes on past entries', () => {
    const logged = entries.map((entry, i) => i < 3 ? { ...entry, tailoringNote: 'Added a project relevant to this role.' } : entry);
    expect(getLogProgress(mission, logged.slice(0, 9)).reachedTarget).toBe(false);
    expect(getLogProgress(mission, logged)).toEqual({ count: 10, tailored: 3, reachedTarget: true });
  });

  it('describes zero logs and each remaining target in plain words', () => {
    const progress = getLogProgress(mission, []);
    expect(progress).toEqual({ count: 0, tailored: 0, reachedTarget: false });
    expect(applicationWorkRemaining(0, 0, 10)).toBe('10 more applications and 3 tailoring notes to go');
    expect(applicationWorkRemaining(1, 0, 10)).toBe('9 more applications and 3 tailoring notes to go');
    expect(applicationWorkRemaining(10, 2, 10)).toBe('1 more tailoring note to go');
    expect(applicationWorkRemaining(9, 4, 10)).toBe('1 more application to go');
  });

  it('shows the actual counts above target and lowers them when a tailored entry is deleted', () => {
    const tailored = { createdAt: '2026-11-21', tailoringNote: '  Emphasized results  ' };
    const aboveTarget = [...entries, tailored, tailored, tailored, tailored];
    expect(getLogProgress(mission, aboveTarget)).toEqual({ count: 14, tailored: 4, reachedTarget: true });
    expect(applicationWorkRemaining(14, 4, 10)).toBeNull();
    expect(getLogProgress(mission, aboveTarget.slice(2, -2))).toEqual({ count: 10, tailored: 2, reachedTarget: false });
  });

  it('leaves other application missions based on their original count and date', () => {
    const recommended = { ...mission, source: 'recommended' as const, templateKey: 'REC_APPLICATION_PUSH', targetCount: 5 };
    expect(getLogProgress(recommended, entries)).toEqual({ count: 10, tailored: null, reachedTarget: true });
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
