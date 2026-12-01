// Unit tests for src/game/streaks.ts (docs/05 §9: daily/weekly streaks, the display rule).

import { buildStreakHistory, displayStreaks, recomputeStreaksFromActiveDays, updateStreaks } from '@/game/streaks';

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

describe('streak history and a one-day freeze', () => {
  it('treats several actions on one day as one active day, including late data', () => {
    const state = buildStreakHistory(['2026-11-25', '2026-11-23', '2026-11-25', '2026-11-24'], [], wed);
    expect(state.dailyStreak).toBe(3);
    expect(state.milestones).toContain('daily_3');
  });

  it('keeps a milestone earned before the latest day when late activity repairs the run', () => {
    const thursday = new Date(2026, 10, 26);
    const state = buildStreakHistory(['2026-11-23', '2026-11-25', '2026-11-26', '2026-11-24'], [], thursday);
    expect(state.dailyStreak).toBe(4);
    expect(state.milestoneDays.daily_3).toBe('2026-11-25');
    expect(state.milestones).toContain('daily_3');
  });

  it('can protect a single missed day without counting it toward daily or weekly milestones', () => {
    const before = buildStreakHistory(['2026-11-23'], [], wed);
    expect(before.canFreeze).toBe(true);
    expect(displayStreaks(before, wed).dailyStreak).toBe(0);

    const protectedRun = buildStreakHistory(['2026-11-23'], ['2026-11-24'], wed);
    expect(displayStreaks(protectedRun, wed).dailyStreak).toBe(1);
    expect(protectedRun.canFreeze).toBe(false);
    expect(protectedRun.lastActiveDate).toBe('2026-11-23');

    const resumed = buildStreakHistory(['2026-11-23', '2026-11-25'], ['2026-11-24'], wed);
    expect(resumed.dailyStreak).toBe(2);
    expect(resumed.milestones).not.toContain('daily_3');
    expect(displayStreaks(protectedRun, new Date(2026, 10, 26)).dailyStreak).toBe(0);
  });

  it('only uses one freeze per run and allows another after the run breaks', () => {
    const days = ['2026-11-23', '2026-11-25'];
    const frozen = ['2026-11-24'];
    expect(buildStreakHistory(days, frozen, new Date(2026, 10, 27)).canFreeze).toBe(false);

    const restarted = buildStreakHistory([...days, '2026-11-28'], frozen, nextMon);
    expect(restarted.dailyStreak).toBe(1);
    expect(restarted.canFreeze).toBe(true);
  });

  it('can protect a Sunday without granting an active week for the freeze itself', () => {
    const state = buildStreakHistory(['2026-11-28', '2026-11-30'], ['2026-11-29'], nextMon);
    expect(state.dailyStreak).toBe(2);
    expect(state.weeklyStreak).toBe(2);
    expect(state.milestones).toEqual(['weekly_2']);
  });

  it('compares local dates across daylight saving transitions', () => {
    const springMonday = new Date(2026, 2, 9, 0, 10);
    expect(buildStreakHistory(['2026-03-07', '2026-03-08', '2026-03-09'], [], springMonday).dailyStreak).toBe(3);

    const fallMonday = new Date(2026, 10, 2, 0, 10);
    expect(buildStreakHistory(['2026-10-31', '2026-11-02'], ['2026-11-01'], fallMonday).dailyStreak).toBe(2);
  });
});

test('best week counts distinct active days from Monday to Sunday without counting freezes', () => {
  const history = buildStreakHistory([
    '2026-11-16', '2026-11-18', '2026-11-18', '2026-11-22',
    '2026-11-23', '2026-11-24', '2026-11-29',
  ], ['2026-11-17'], new Date(2026, 10, 24));
  expect(history.bestWeekDays).toBe(3);
  expect(buildStreakHistory([], [], new Date(2026, 10, 24)).bestWeekDays).toBe(0);
});
