// Unit tests for src/game/streaks.ts (docs/05 §9: daily/weekly streaks, the display rule).

import { displayStreaks, recomputeStreaksFromActiveDays, updateStreaks } from '@/game/streaks';

// A fixed week: Mon 2026-11-23 .. Sun 2026-11-29.
const mon = new Date(2026, 10, 23);
const tue = new Date(2026, 10, 24);
const wed = new Date(2026, 10, 25);
const sun = new Date(2026, 10, 29);
const nextMon = new Date(2026, 10, 30);

describe('updateStreaks — daily streak', () => {
  it('consecutive active days go 1 -> 2 -> 3', () => {
    const day1 = updateStreaks({ dailyStreak: 0, weeklyStreak: 0, lastActiveDate: null }, mon);
    expect(day1.dailyStreak).toBe(1);

    const day2 = updateStreaks(
      { dailyStreak: day1.dailyStreak, weeklyStreak: day1.weeklyStreak, lastActiveDate: day1.lastActiveDate },
      tue,
    );
    expect(day2.dailyStreak).toBe(2);

    const day3 = updateStreaks(
      { dailyStreak: day2.dailyStreak, weeklyStreak: day2.weeklyStreak, lastActiveDate: day2.lastActiveDate },
      wed,
    );
    expect(day3.dailyStreak).toBe(3);
    expect(day3.milestones).toContain('daily_3');
  });

  it('a skipped day resets the daily streak to 1', () => {
    const thursday = new Date(2026, 10, 26);
    const saturday = new Date(2026, 10, 28); // skipped Friday
    const result = updateStreaks({ dailyStreak: 5, weeklyStreak: 1, lastActiveDate: '2026-11-26' }, saturday);
    expect(result.dailyStreak).toBe(1);
    expect(thursday).toBeTruthy(); // just documents which day was "last active" above
  });

  it('being active the same day twice does not change anything', () => {
    const result = updateStreaks({ dailyStreak: 4, weeklyStreak: 2, lastActiveDate: '2026-11-25' }, wed);
    expect(result.dailyStreak).toBe(4);
    expect(result.weeklyStreak).toBe(2);
    expect(result.milestones).toEqual([]);
  });
});

describe('updateStreaks — weekly streak', () => {
  it('Monday after an active Sunday adds +1 to the weekly streak', () => {
    const result = updateStreaks({ dailyStreak: 3, weeklyStreak: 1, lastActiveDate: '2026-11-29' }, nextMon);
    expect(result.weeklyStreak).toBe(2);
    expect(result.milestones).toContain('weekly_2');
  });

  it('skipping a whole week resets the weekly streak to 1', () => {
    const twoWeeksLater = new Date(2026, 11, 7); // Monday, 2 weeks after the last active day
    const result = updateStreaks({ dailyStreak: 3, weeklyStreak: 3, lastActiveDate: '2026-11-23' }, twoWeeksLater);
    expect(result.weeklyStreak).toBe(1);
    expect(result.dailyStreak).toBe(1);
  });
});

describe('displayStreaks', () => {
  it('shows 0 once the last active day is before yesterday', () => {
    const today = new Date(2026, 10, 27); // Friday
    const lastActive = '2026-11-25'; // Wednesday — 2 days ago
    const result = displayStreaks({ dailyStreak: 5, weeklyStreak: 2, lastActiveDate: lastActive }, today);
    expect(result.dailyStreak).toBe(0);
  });

  it('still shows the real streak when the last active day was yesterday', () => {
    const today = new Date(2026, 10, 27);
    const result = displayStreaks({ dailyStreak: 5, weeklyStreak: 2, lastActiveDate: '2026-11-26' }, today);
    expect(result.dailyStreak).toBe(5);
  });
});

describe('recomputeStreaksFromActiveDays', () => {
  it('replays a run of active days into the same final streak updateStreaks would reach', () => {
    const result = recomputeStreaksFromActiveDays(['2026-11-23', '2026-11-24', '2026-11-25']);
    expect(result.dailyStreak).toBe(3);
    expect(result.weeklyStreak).toBe(1);
    expect(result.bestDailyStreak).toBe(3);
    expect(result.lastActiveDate).toBe('2026-11-25');
  });

  it('tracks the best streak even after it later resets', () => {
    const result = recomputeStreaksFromActiveDays(['2026-11-23', '2026-11-24', '2026-11-30']); // gap, then reset
    expect(result.dailyStreak).toBe(1);
    expect(result.bestDailyStreak).toBe(2);
  });
});
