// Unit tests for src/game/stats.ts (docs/04 §8/§9: response rate, this-week count).

import { buildDashboardStats, buildSquadStats, buildUserStats, type StatsProfile } from '@/game/stats';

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

describe('dashboard stats', () => {
  it('compares calendar weeks and reports the dashboard totals', () => {
    const stats = buildDashboardStats(
      {
        applications: [
          { status: 'applied', appliedOn: '2026-11-16' },
          { status: 'rejected', appliedOn: '2026-11-23' },
          { status: 'responded', appliedOn: '2026-11-29' },
          { status: 'applied', appliedOn: '2026-11-30' },
        ],
        coffeeChats: [{}],
        interviews: [],
      },
      { ...baseProfile, xpTotal: 250 },
      [{ status: 'completed' }, { status: 'available' }],
      today,
    );
    expect(stats).toMatchObject({
      totalApplications: 4, responsePercent: '50%', applicationsThisWeek: 2,
      applicationsLastWeek: 1, direction: '↑', coffeeChats: 1, interviews: 0,
      missionsCompleted: 1, totalXp: 250,
    });
  });

  it('shows a down arrow when only last week has applications', () => {
    expect(buildDashboardStats(
      { applications: [{ status: 'applied', appliedOn: '2026-11-22' }], coffeeChats: [], interviews: [] },
      { ...baseProfile, xpTotal: 0 }, [], today,
    ).direction).toBe('↓');
  });
});

it('computes raid and member progress from weekly dates while excluding bots from the target', () => {
  const members = [
    { id: 'human', isBot: false, dailyStreak: 3, weeklyStreak: 1, lastActiveDate: '2026-11-24' },
    { id: 'offline', isBot: false, dailyStreak: 4, weeklyStreak: 1, lastActiveDate: '2026-11-23' },
    { id: 'bot', isBot: true, dailyStreak: 0, weeklyStreak: 0, lastActiveDate: null },
  ];
  const stats = buildSquadStats(members, [
    { userId: 'human', appliedOn: '2026-11-23' },
    { userId: 'human', appliedOn: '2026-11-22' },
    { userId: 'bot', appliedOn: '2026-11-24' },
  ], 2, today);
  expect(stats).toMatchObject({
    memberStats: {
      human: { applicationsThisWeek: 1, dailyStreak: 3 },
      offline: { applicationsThisWeek: 0, dailyStreak: 0 },
      bot: { applicationsThisWeek: 1, dailyStreak: 0 },
    },
    raid: { current: 1, target: 2, reached: false },
    progressPercent: 50, daysLeft: 5, membersCount: 3,
  });
  expect(buildSquadStats(members, [{ userId: 'human', appliedOn: '2026-11-23' }], 2, new Date(2026, 10, 30)))
    .toMatchObject({ raid: { current: 0 }, progressPercent: 0, daysLeft: 7 });
});

it('keeps the squad roster and streaks available when weekly applications fail to load', () => {
  const members = [{ id: 'alex', isBot: false, dailyStreak: 2, weeklyStreak: 1, lastActiveDate: '2026-11-24' }];
  expect(buildSquadStats(members, null, 40, today)).toMatchObject({
    membersCount: 1,
    memberStats: { alex: { applicationsThisWeek: null, dailyStreak: 2 } },
    raid: null,
    daysLeft: 5,
  });
});
