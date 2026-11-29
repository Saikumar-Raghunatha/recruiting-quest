// Checks both sample histories against the real recommendation, streak, and XP rules.

import { newBadges } from '@/game/badges';
import { recommend } from '@/game/engine';
import { buildVariantA, buildVariantB, replaySampleXp } from '@/game/sampleData';
import { buildUserStats } from '@/game/stats';
import { MILESTONE_REASON, recomputeStreaksFromActiveDays } from '@/game/streaks';
import { levelFor, PER_ENTRY_REASON } from '@/game/xp';
import { isThisWeek, toLocalDateString } from '@/utils/dates';

const cases = [
  {
    name: 'A', build: buildVariantA, counts: [4, 5, 6, 3], responses: 1, chats: 3, interviews: 0, xp: 600,
    recommendations: ['REC_REWORK_RESUME', 'REC_GET_REFERRALS', 'REC_APPLICATION_PUSH'],
  },
  {
    name: 'B', build: buildVariantB, counts: [3, 3, 4, 2], responses: 3, chats: 4, interviews: 3, xp: 610,
    recommendations: ['REC_PRACTICE_BEHAVIORAL', 'REC_PRACTICE_CASE', 'REC_APPLICATION_PUSH'],
  },
];

describe.each(cases)('Variant $name', ({ build, counts, responses, chats, interviews, xp, recommendations }) => {
  test.each([0, 1, 2, 3, 4, 5, 6])('loads a consistent history for weekday %i', (weekday) => {
    const today = new Date(2026, 10, 1 + weekday, 0, 0);
    const data = build('demo-user', today);
    const stats = buildUserStats(data, {
      currentStage: 4, weeklyHours: 8, targetRole: 'Data Analyst', targetDate: null,
    }, today);

    expect(data.userId).toBe('demo-user');
    expect(stats).toMatchObject({
      totalApplications: counts.reduce((sum, count) => sum + count),
      responses, interviews, offers: 0, coffeeChats: chats,
    });
    counts.forEach((count, index) => {
      const week = new Date(today.getFullYear(), today.getMonth(), today.getDate() + (index - 3) * 7);
      expect(data.applications.filter(({ appliedOn }) => isThisWeek(appliedOn, week))).toHaveLength(count);
    });
    expect(recommend(stats, [], today).map(({ templateKey }) => templateKey)).toEqual(recommendations);

    const timestamps = [
      ...data.applications.map(({ createdAt }) => createdAt),
      ...data.coffeeChats.map(({ createdAt }) => createdAt),
      ...data.interviews.map(({ createdAt }) => createdAt),
      ...data.completions.map(({ completedAt }) => completedAt),
      ...data.xpEvents.map(({ createdAt }) => createdAt),
      ...data.feedItems.map(({ createdAt }) => createdAt),
    ];
    expect(timestamps.every((timestamp) => new Date(timestamp) <= today)).toBe(true);
    expect(data.completions).toHaveLength(5);
    const applicationMission = data.completions.find(({ templateKey }) => templateKey === 'S3_APPLICATIONS_10')!;
    const applicationsAtCompletion = data.applications.filter(({ createdAt }) => createdAt <= applicationMission.completedAt);
    expect(applicationsAtCompletion.filter(({ tailoringNote }) => tailoringNote?.trim())).toHaveLength(3);
    expect(applicationMission.completedAt).toBe(
      [data.applications[9].createdAt, data.coffeeChats[2].createdAt].sort()[1],
    );
    expect(isThisWeek(toLocalDateString(new Date(applicationMission.completedAt)),
      new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7))).toBe(true);

    const activeDays = data.xpEvents.map(({ createdAt }) => toLocalDateString(new Date(createdAt)));
    const streaks = recomputeStreaksFromActiveDays(activeDays);
    expect(streaks).toMatchObject({ dailyStreak: 3, weeklyStreak: 4 });
    const total = data.xpEvents.reduce((sum, event) => sum + event.amount, 0);
    expect(total).toBe(xp);
    expect(levelFor(total)).toBe(4);
    expect(newBadges({
      totalApplications: stats.totalApplications, coffeeChats: stats.coffeeChats,
      realInterviewApproved: false, offerApproved: false, reviewsCompleted: 0,
    }, streaks, [])).toEqual(['FIRST_APPLICATION', 'NETWORKER', 'TEN_APPS_CLUB', 'STEADY']);
    expect(data.feedItems).toHaveLength(3);
  });
});

test('replay uses the remaining daily cap and does not repay a milestone for the same streak', () => {
  const date = new Date(2026, 10, 27);
  const data = buildVariantA('demo-user', date);
  const priorEvents = [
    { amount: 58, reason: PER_ENTRY_REASON.application, createdAt: date.toISOString() },
    { amount: 20, reason: MILESTONE_REASON.daily_3, createdAt: date.toISOString() },
  ];
  const events = replaySampleXp(data, priorEvents);
  expect(events.filter(({ reason, createdAt }) => reason === PER_ENTRY_REASON.application && createdAt === date.toISOString())
    .reduce((sum, { amount }) => sum + amount, 0)).toBe(2);
  expect(events.some(({ reason }) => reason === MILESTONE_REASON.daily_3)).toBe(false);
});
