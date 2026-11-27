// Unit tests for src/game/stats.ts (docs/04 §8/§9: response rate, this-week count).

import { buildUserStats, type StatsProfile } from '@/game/stats';

const baseProfile: StatsProfile = {
  currentStage: 3,
  weeklyHours: 8,
  targetRole: 'Data Analyst',
  targetDate: '2026-12-31',
};

// A fixed Wednesday, so "this week" runs Monday 2026-11-23 to Sunday 2026-11-29.
const today = new Date(2026, 10, 25);

describe('buildUserStats', () => {
  it('response rate is 0 with 0 applications, not NaN', () => {
    const stats = buildUserStats({ applications: [], coffeeChats: [], interviews: [] }, baseProfile, today);
    expect(stats.totalApplications).toBe(0);
    expect(stats.responseRate).toBe(0);
  });

  it('response rate counts any status other than applied as a response', () => {
    const stats = buildUserStats(
      {
        applications: [
          { status: 'applied', appliedOn: '2026-11-20' },
          { status: 'responded', appliedOn: '2026-11-20' },
          { status: 'rejected', appliedOn: '2026-11-20' },
          { status: 'offer', appliedOn: '2026-11-20' },
        ],
        coffeeChats: [],
        interviews: [],
      },
      baseProfile,
      today,
    );
    expect(stats.totalApplications).toBe(4);
    expect(stats.responses).toBe(3);
    expect(stats.responseRate).toBe(0.75);
    expect(stats.offers).toBe(1);
  });

  it('counts only applications on/after this Monday as "this week"', () => {
    const stats = buildUserStats(
      {
        applications: [
          { status: 'applied', appliedOn: '2026-11-22' }, // last Sunday — not this week
          { status: 'applied', appliedOn: '2026-11-23' }, // this Monday
          { status: 'applied', appliedOn: '2026-11-25' }, // this Wednesday (today)
          { status: 'applied', appliedOn: '2026-11-29' }, // this Sunday
          { status: 'applied', appliedOn: '2026-11-30' }, // next Monday — not this week
        ],
        coffeeChats: [],
        interviews: [],
      },
      baseProfile,
      today,
    );
    expect(stats.applicationsThisWeek).toBe(3);
  });

  it('carries currentStage/weeklyHours/targetRole straight from the profile', () => {
    const stats = buildUserStats({ applications: [], coffeeChats: [], interviews: [] }, baseProfile, today);
    expect(stats.currentStage).toBe(3);
    expect(stats.weeklyHours).toBe(8);
    expect(stats.targetRole).toBe('Data Analyst');
  });

  it('computes daysToTarget from the profile target date, and 0 when there is none', () => {
    const withTarget = buildUserStats({ applications: [], coffeeChats: [], interviews: [] }, baseProfile, today);
    expect(withTarget.daysToTarget).toBe(36);

    const withoutTarget = buildUserStats(
      { applications: [], coffeeChats: [], interviews: [] },
      { ...baseProfile, targetDate: null },
      today,
    );
    expect(withoutTarget.daysToTarget).toBe(0);
  });

  it('counts coffee chats and interviews by length only', () => {
    const stats = buildUserStats(
      { applications: [], coffeeChats: [{}, {}, {}], interviews: [{}] },
      baseProfile,
      today,
    );
    expect(stats.coffeeChats).toBe(3);
    expect(stats.interviews).toBe(1);
  });
});
