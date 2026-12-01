// Streak update rule, display rule and milestone detection (docs/05 §4). Pure logic only —
// no Supabase, no React (docs/07 §3).

import { mondayOf, parseLocalDateString, toLocalDateString } from '@/utils/dates';

export const STREAK_RULE = 'A day counts when you log an application, coffee chat, or interview, or complete a mission.';
export const STREAK_FREEZE_RULE = 'If you missed yesterday, you can use one freeze per streak before your next qualifying action. The freeze keeps your run going without adding a day.';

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

function dateOffset(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function dayKey(date: Date, offset = 0): string {
  return toLocalDateString(dateOffset(date, offset));
}

/** Advances once for a real active day. A recorded freeze can bridge the preceding gap. */
export function updateStreaks(state: StreakState, today: Date = new Date(), frozenOn?: string): StreakUpdateResult {
  const todayStr = dayKey(today);
  if (state.lastActiveDate === todayStr) {
    return { dailyStreak: state.dailyStreak, weeklyStreak: state.weeklyStreak, lastActiveDate: todayStr, milestones: [] };
  }

  const consecutive = state.lastActiveDate === dayKey(today, -1)
    || (state.lastActiveDate === dayKey(today, -2) && frozenOn === dayKey(today, -1));
  const newDaily = consecutive ? state.dailyStreak + 1 : 1;
  const thisMonday = mondayOf(today);
  const lastMonday = state.lastActiveDate ? mondayOf(parseLocalDateString(state.lastActiveDate)) : null;
  const lastWeek = lastMonday && dayKey(lastMonday) === dayKey(thisMonday, -7);
  const sameWeek = lastMonday && dayKey(lastMonday) === dayKey(thisMonday);
  const newWeekly = sameWeek ? state.weeklyStreak : lastWeek ? state.weeklyStreak + 1 : 1;

  const milestones = detectMilestones(state.dailyStreak, newDaily, state.weeklyStreak, newWeekly);

  return { dailyStreak: newDaily, weeklyStreak: newWeekly, lastActiveDate: todayStr, milestones };
}

export type DisplayStreakState = StreakState & { streakFrozenOn?: string | null };

/** A frozen yesterday keeps the number visible until the current local day ends. */
export function displayStreaks(state: DisplayStreakState, today: Date = new Date()): { dailyStreak: number; weeklyStreak: number } {
  if (!state.lastActiveDate) return { dailyStreak: 0, weeklyStreak: 0 };

  const yesterday = dayKey(today, -1);
  const protectedThroughYesterday = state.streakFrozenOn === yesterday && state.lastActiveDate === dayKey(today, -2);
  const lastWeekMonday = dayKey(mondayOf(today), -7);

  return {
    dailyStreak: state.lastActiveDate >= yesterday || protectedThroughYesterday ? state.dailyStreak : 0,
    weeklyStreak: state.lastActiveDate >= lastWeekMonday ? state.weeklyStreak : 0,
  };
}

export type RecomputedStreaks = {
  dailyStreak: number;
  weeklyStreak: number;
  bestDailyStreak: number;
  bestWeeklyStreak: number;
  lastActiveDate: string | null;
};

/** Replays chronological local calendar days so a late approval can fill an earlier gap. */
export function buildStreakHistory(activeDays: string[], frozenDays: string[], today: Date = new Date()) {
  const active = [...new Set(activeDays)].filter((day) => day <= dayKey(today)).sort();
  const frozen = new Set(frozenDays);
  let state: StreakState = { dailyStreak: 0, weeklyStreak: 0, lastActiveDate: null };
  let bestDailyStreak = 0;
  let bestWeeklyStreak = 0;
  let bestWeekDays = 0;
  let activeWeek: string | null = null;
  let activeWeekDays = 0;
  let streakFrozenOn: string | null = null;
  let dailyRunStart: string | null = null;
  let weeklyRunStart: string | null = null;
  const milestoneDays: Partial<Record<Milestone, string>> = {};

  for (const key of active) {
    const day = parseLocalDateString(key);
    const week = dayKey(mondayOf(day));
    activeWeekDays = week === activeWeek ? activeWeekDays + 1 : 1;
    activeWeek = week;
    bestWeekDays = Math.max(bestWeekDays, activeWeekDays);
    const yesterday = dayKey(day, -1);
    const bridge = streakFrozenOn === null && frozen.has(yesterday) && state.lastActiveDate === dayKey(day, -2);
    const outcome = updateStreaks(state, day, bridge ? yesterday : undefined);
    if (outcome.dailyStreak === 1) {
      streakFrozenOn = null;
      dailyRunStart = key;
      delete milestoneDays.daily_3;
      delete milestoneDays.daily_7;
    }
    if (bridge) streakFrozenOn = yesterday;
    if (outcome.weeklyStreak === 1) {
      weeklyRunStart = week;
      delete milestoneDays.weekly_2;
      delete milestoneDays.weekly_4;
    }
    bestDailyStreak = Math.max(bestDailyStreak, outcome.dailyStreak);
    bestWeeklyStreak = Math.max(bestWeeklyStreak, outcome.weeklyStreak);
    for (const milestone of outcome.milestones) milestoneDays[milestone] = key;
    state = { dailyStreak: outcome.dailyStreak, weeklyStreak: outcome.weeklyStreak, lastActiveDate: key };
  }

  const missedYesterday = state.lastActiveDate === dayKey(today, -2);
  if (missedYesterday && streakFrozenOn === null && frozen.has(dayKey(today, -1))) {
    streakFrozenOn = dayKey(today, -1);
  }

  return {
    ...state, bestDailyStreak, bestWeeklyStreak, bestWeekDays, streakFrozenOn, milestoneDays, dailyRunStart, weeklyRunStart,
    milestones: Object.keys(milestoneDays) as Milestone[],
    canFreeze: missedYesterday && streakFrozenOn === null,
  };
}

export type StreakHistory = ReturnType<typeof buildStreakHistory>;

/** Rebuilds an unfrozen streak from its local calendar days. */
export function recomputeStreaksFromActiveDays(activeDayStrings: string[]): RecomputedStreaks {
  const latest = [...activeDayStrings].sort().at(-1);
  const { dailyStreak, weeklyStreak, bestDailyStreak, bestWeeklyStreak, lastActiveDate } =
    buildStreakHistory(activeDayStrings, [], latest ? parseLocalDateString(latest) : new Date());
  return { dailyStreak, weeklyStreak, bestDailyStreak, bestWeeklyStreak, lastActiveDate };
}
