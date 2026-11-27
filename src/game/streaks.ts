// Streak update rule, display rule and milestone detection (docs/05 §4). Pure logic only —
// no Supabase, no React (docs/07 §3).

import { localDay, mondayOf, parseLocalDateString, toLocalDateString } from '@/utils/dates';

export type Milestone = 'daily_3' | 'daily_7' | 'weekly_2' | 'weekly_4';

/** XP paid the one time each milestone is first reached (docs/05 §2). */
export const MILESTONE_XP: Record<Milestone, number> = {
  daily_3: 20,
  daily_7: 50,
  weekly_2: 40,
  weekly_4: 100,
};

export const MILESTONE_REASON: Record<Milestone, string> = {
  daily_3: 'Daily streak reached 3',
  daily_7: 'Daily streak reached 7',
  weekly_2: 'Weekly streak reached 2',
  weekly_4: 'Weekly streak reached 4',
};

export type StreakState = {
  dailyStreak: number;
  weeklyStreak: number;
  /** "YYYY-MM-DD", or null if the user has never had an active day yet. */
  lastActiveDate: string | null;
};

export type StreakUpdateResult = {
  dailyStreak: number;
  weeklyStreak: number;
  /** Always today — this is what `last_active_date` becomes. */
  lastActiveDate: string;
  /** Any milestone(s) this update just crossed into, in no particular order. */
  milestones: Milestone[];
};

function detectMilestones(prevDaily: number, newDaily: number, prevWeekly: number, newWeekly: number): Milestone[] {
  const milestones: Milestone[] = [];
  if (prevDaily < 3 && newDaily >= 3) milestones.push('daily_3');
  if (prevDaily < 7 && newDaily >= 7) milestones.push('daily_7');
  if (prevWeekly < 2 && newWeekly >= 2) milestones.push('weekly_2');
  if (prevWeekly < 4 && newWeekly >= 4) milestones.push('weekly_4');
  return milestones;
}

/**
 * The streak update rule (docs/05 §4 table), run every time an XP event is saved. Calling
 * this twice for the same `today` is safe — the second call is a no-op (the "today" row).
 */
export function updateStreaks(state: StreakState, today: Date = new Date()): StreakUpdateResult {
  const todayStr = toLocalDateString(today);

  if (state.lastActiveDate === todayStr) {
    return { dailyStreak: state.dailyStreak, weeklyStreak: state.weeklyStreak, lastActiveDate: todayStr, milestones: [] };
  }

  let newDaily: number;
  let newWeekly: number;

  if (!state.lastActiveDate) {
    newDaily = 1;
    newWeekly = 1;
  } else {
    const last = parseLocalDateString(state.lastActiveDate);
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    const thisMonday = mondayOf(today);
    const lastActiveMonday = mondayOf(last);
    const oneWeekAgoMonday = new Date(thisMonday.getFullYear(), thisMonday.getMonth(), thisMonday.getDate() - 7);

    const wasYesterday = localDay(last).getTime() === localDay(yesterday).getTime();
    const sameWeek = lastActiveMonday.getTime() === thisMonday.getTime();
    const wasLastWeek = lastActiveMonday.getTime() === oneWeekAgoMonday.getTime();

    if (wasYesterday) {
      newDaily = state.dailyStreak + 1;
      newWeekly = sameWeek ? state.weeklyStreak : state.weeklyStreak + 1;
    } else if (sameWeek) {
      newDaily = 1;
      newWeekly = state.weeklyStreak;
    } else if (wasLastWeek) {
      newDaily = 1;
      newWeekly = state.weeklyStreak + 1;
    } else {
      newDaily = 1;
      newWeekly = 1;
    }
  }

  const milestones = detectMilestones(state.dailyStreak, newDaily, state.weeklyStreak, newWeekly);

  return { dailyStreak: newDaily, weeklyStreak: newWeekly, lastActiveDate: todayStr, milestones };
}

export type DisplayStreakState = {
  dailyStreak: number;
  weeklyStreak: number;
  lastActiveDate: string | null;
};

/**
 * Display rule (docs/05 §4): a streak that's gone stale shows as 0 even before the database
 * resets it on the next activity. Daily breaks once `last_active_date` is before yesterday;
 * weekly breaks once it's before last week.
 */
export function displayStreaks(state: DisplayStreakState, today: Date = new Date()): { dailyStreak: number; weeklyStreak: number } {
  if (!state.lastActiveDate) return { dailyStreak: 0, weeklyStreak: 0 };

  const last = parseLocalDateString(state.lastActiveDate);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const isBeforeYesterday = localDay(last).getTime() < localDay(yesterday).getTime();

  const thisMonday = mondayOf(today);
  const lastWeekMonday = new Date(thisMonday.getFullYear(), thisMonday.getMonth(), thisMonday.getDate() - 7);
  const isBeforeLastWeek = mondayOf(last).getTime() < lastWeekMonday.getTime();

  return {
    dailyStreak: isBeforeYesterday ? 0 : state.dailyStreak,
    weeklyStreak: isBeforeLastWeek ? 0 : state.weeklyStreak,
  };
}

export type RecomputedStreaks = {
  dailyStreak: number;
  weeklyStreak: number;
  bestDailyStreak: number;
  bestWeeklyStreak: number;
  lastActiveDate: string | null;
};

/**
 * Rebuilds daily/weekly streaks (plus their best-ever values) from scratch given every
 * active day's date string ("YYYY-MM-DD", order doesn't matter, duplicates are fine) —
 * `recomputeProfile` (docs/05 §4) replays `updateStreaks` over them in order.
 */
export function recomputeStreaksFromActiveDays(activeDayStrings: string[]): RecomputedStreaks {
  const uniqueSortedDays = Array.from(new Set(activeDayStrings)).sort();

  let state: StreakState = { dailyStreak: 0, weeklyStreak: 0, lastActiveDate: null };
  let bestDaily = 0;
  let bestWeekly = 0;

  for (const dayString of uniqueSortedDays) {
    const result = updateStreaks(state, parseLocalDateString(dayString));
    state = { dailyStreak: result.dailyStreak, weeklyStreak: result.weeklyStreak, lastActiveDate: result.lastActiveDate };
    bestDaily = Math.max(bestDaily, result.dailyStreak);
    bestWeekly = Math.max(bestWeekly, result.weeklyStreak);
  }

  return {
    dailyStreak: state.dailyStreak,
    weeklyStreak: state.weeklyStreak,
    bestDailyStreak: bestDaily,
    bestWeeklyStreak: bestWeekly,
    lastActiveDate: state.lastActiveDate,
  };
}
