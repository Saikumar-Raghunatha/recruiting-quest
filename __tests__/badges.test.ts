// Unit tests for src/game/badges.ts (docs/05 §9: the TEN_APPS_CLUB case, plus the rest of
// the 8 conditions for coverage).

import { newBadges, type BadgeProfile, type BadgeStats } from '@/game/badges';

const baseStats: BadgeStats = {
  totalApplications: 0,
  coffeeChats: 0,
  realInterviewApproved: false,
  offerApproved: false,
  reviewsCompleted: 0,
};

const baseProfile: BadgeProfile = { dailyStreak: 0, weeklyStreak: 0 };

describe('newBadges', () => {
  it('the 10th application earns TEN_APPS_CLUB (and FIRST_APPLICATION) once', () => {
    const earned = newBadges({ ...baseStats, totalApplications: 10 }, baseProfile, []);
    expect(earned).toContain('TEN_APPS_CLUB');
    expect(earned).toContain('FIRST_APPLICATION');
  });

  it('the 11th application does not re-award TEN_APPS_CLUB', () => {
    const earned = newBadges(
      { ...baseStats, totalApplications: 11 },
      baseProfile,
      ['TEN_APPS_CLUB', 'FIRST_APPLICATION'],
    );
    expect(earned).toEqual([]);
  });

  it('each of the 8 conditions awards its own badge', () => {
    expect(newBadges({ ...baseStats, totalApplications: 1 }, baseProfile, [])).toEqual(['FIRST_APPLICATION']);
    expect(newBadges({ ...baseStats, coffeeChats: 3 }, baseProfile, [])).toEqual(['NETWORKER']);
    expect(newBadges({ ...baseStats, realInterviewApproved: true }, baseProfile, [])).toEqual(['FIRST_INTERVIEW']);
    expect(newBadges({ ...baseStats, reviewsCompleted: 3 }, baseProfile, [])).toEqual(['SQUAD_HELPER']);
    expect(newBadges(baseStats, { ...baseProfile, dailyStreak: 7 }, [])).toEqual(['ON_FIRE']);
    expect(newBadges(baseStats, { ...baseProfile, weeklyStreak: 4 }, [])).toEqual(['STEADY']);
    expect(newBadges({ ...baseStats, offerApproved: true }, baseProfile, [])).toEqual(['OFFER_UNLOCKED']);
  });

  it('never re-awards anything already in alreadyEarned', () => {
    const everyCondition: BadgeStats = {
      totalApplications: 10,
      coffeeChats: 5,
      realInterviewApproved: true,
      offerApproved: true,
      reviewsCompleted: 5,
    };
    const everyBadgeKey = [
      'FIRST_APPLICATION',
      'NETWORKER',
      'TEN_APPS_CLUB',
      'FIRST_INTERVIEW',
      'SQUAD_HELPER',
      'ON_FIRE',
      'STEADY',
      'OFFER_UNLOCKED',
    ];
    const earned = newBadges(everyCondition, { dailyStreak: 7, weeklyStreak: 4 }, everyBadgeKey);
    expect(earned).toEqual([]);
  });
});
