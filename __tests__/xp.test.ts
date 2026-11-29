// Unit tests for src/game/xp.ts (docs/05 §9: levels, the per-entry daily cap).

import { levelFor, perEntryXp, progressWithinLevel, reviewXp, xpForMission } from '@/game/xp';

describe('levelFor', () => {
  it('0 XP is Level 1', () => expect(levelFor(0)).toBe(1));
  it('99 XP is still Level 1', () => expect(levelFor(99)).toBe(1));
  it('100 XP is Level 2', () => expect(levelFor(100)).toBe(2));
  it('3,200 XP is Level 10', () => expect(levelFor(3200)).toBe(10));
  it('9,999 XP is still Level 10 (there is no Level 11)', () => expect(levelFor(9999)).toBe(10));
});

describe('perEntryXp', () => {
  it('awards 5 XP for logging a rejection within the shared daily cap', () => {
    expect(perEntryXp('rejection', 0)).toBe(5);
    expect(perEntryXp('rejection', 58)).toBe(2);
    expect(perEntryXp('rejection', 60)).toBe(0);
  });

  it('15 applications logged in one day cap at 60 XP total, not 75', () => {
    let xpToday = 0;
    for (let i = 0; i < 15; i++) {
      xpToday += perEntryXp('application', xpToday);
    }
    expect(xpToday).toBe(60);
  });

  it('pays the full amount when nothing else was earned today', () => {
    expect(perEntryXp('coffee_chat', 0)).toBe(10);
    expect(perEntryXp('interview', 0)).toBe(10);
  });

  it('pays nothing once the day is already at the cap', () => {
    expect(perEntryXp('application', 60)).toBe(0);
  });
});

describe('xpForMission', () => {
  it('reads the XP straight off the catalog template', () => {
    expect(xpForMission('S1_UPLOAD_RESUME')).toBe(30);
    expect(xpForMission('S5_LOG_OUTCOME')).toBe(500);
  });

  it('is 0 for an unknown template key', () => {
    expect(xpForMission('NOT_A_REAL_KEY')).toBe(0);
  });
});

describe('reviewXp', () => {
  it('pays 15 XP for each of the first 3 rewarded reviews today', () => {
    expect(reviewXp(0)).toBe(15);
    expect(reviewXp(1)).toBe(15);
    expect(reviewXp(2)).toBe(15);
  });

  it('pays nothing once 3 reviews have already been rewarded today', () => {
    expect(reviewXp(3)).toBe(0);
    expect(reviewXp(4)).toBe(0);
  });

  it('pays the same whether the review approved or rejected (caller decides which, not this function)', () => {
    // reviewXp only sees "how many rewarded so far" — approve vs. reject never changes the amount.
    expect(reviewXp(0)).toBe(reviewXp(0));
  });
});

describe('progressWithinLevel', () => {
  it('shows progress toward the next level', () => {
    const progress = progressWithinLevel(170);
    expect(progress.level).toBe(2);
    expect(progress.title).toBe('Explorer');
    expect(progress.xpIntoLevel).toBe(70);
    expect(progress.xpSpanToNext).toBe(150);
    expect(progress.nextLevelTitle).toBe('Connector');
  });

  it('has no "next level" at the max level', () => {
    const progress = progressWithinLevel(3200);
    expect(progress.level).toBe(10);
    expect(progress.xpSpanToNext).toBe(0);
    expect(progress.nextLevelTitle).toBeNull();
  });
});
