// Calculates personal recruiting totals and squad progress from profiles, missions and logs.

import { raidProgress } from '@/game/raid';
import { displayStreaks, type DisplayStreakState } from '@/game/streaks';
import { daysUntil, isThisWeek, mondayOf, toLocalDateString } from '@/utils/dates';

export type StatsApplicationStatus = 'applied' | 'responded' | 'interviewing' | 'rejected' | 'offer';

/** Only the fields buildUserStats actually needs from each table (docs/02 §4.6–4.8). */
export type StatsApplicationRow = { status: StatsApplicationStatus; appliedOn: string };

export type StatsRows = {
  applications: StatsApplicationRow[];
  /** Only its count matters here — any row shape (e.g. a full CoffeeChat[]) works. */
  coffeeChats: unknown[];
  /** Only its count matters here — any row shape (e.g. a full Interview[]) works. */
  interviews: unknown[];
};

/** Only the profile fields buildUserStats needs (docs/02 §4.2), kept local so this file
 * doesn't import repo/ (docs/07 §3: game/ stays below repo/, not next to it). */
export type StatsProfile = {
  currentStage: 1 | 2 | 3 | 4 | 5;
  weeklyHours: number;
  targetRole: string;
  /** "YYYY-MM-DD", or null if onboarding somehow didn't set one. */
  targetDate: string | null;
};

/** docs/04 §3, copied exactly. */
export type UserStats = {
  totalApplications: number;
  responses: number;
  responseRate: number;
  applicationsThisWeek: number;
  interviews: number;
  offers: number;
  coffeeChats: number;
  currentStage: 1 | 2 | 3 | 4 | 5;
  weeklyHours: number;
  targetRole: string;
  daysToTarget: number;
};

function buildLogStats(rows: StatsRows, today: Date) {
  const totalApplications = rows.applications.length;
  const responses = rows.applications.filter((application) => application.status !== 'applied').length;
  const responseRate = totalApplications === 0 ? 0 : responses / totalApplications;
  const applicationsThisWeek = rows.applications.filter((application) =>
    isThisWeek(application.appliedOn, today),
  ).length;
  const offers = rows.applications.filter((application) => application.status === 'offer').length;

  return {
    totalApplications,
    responses,
    responseRate,
    applicationsThisWeek,
    interviews: rows.interviews.length,
    offers,
    coffeeChats: rows.coffeeChats.length,
  };
}

export function buildUserStats(rows: StatsRows, profile: StatsProfile, today: Date = new Date()): UserStats {
  return {
    ...buildLogStats(rows, today),
    currentStage: profile.currentStage,
    weeklyHours: profile.weeklyHours,
    targetRole: profile.targetRole,
    daysToTarget: profile.targetDate ? daysUntil(profile.targetDate, today) : 0,
  };
}

export function buildDashboardStats(
  rows: StatsRows,
  profile: { xpTotal: number },
  missions: readonly { status: string }[],
  today: Date = new Date(),
) {
  const stats = buildLogStats(rows, today);
  const lastWeek = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7);
  const applicationsLastWeek = rows.applications.filter(({ appliedOn }) => isThisWeek(appliedOn, lastWeek)).length;
  const change = stats.applicationsThisWeek - applicationsLastWeek;
  return {
    ...stats,
    responsePercent: `${Math.round(stats.responseRate * 100)}%`,
    missionsCompleted: missions.filter(({ status }) => status === 'completed').length,
    totalXp: profile.xpTotal,
    applicationsLastWeek,
    direction: change > 0 ? '↑' : change < 0 ? '↓' : '→',
  };
}

export function buildSquadStats(
  members: readonly (DisplayStreakState & { id: string; isBot: boolean })[],
  applications: readonly { userId: string; appliedOn: string }[] | null,
  target: number,
  today: Date = new Date(),
  raidToday = today,
) {
  const weeklyCounts = new Map<string, number>();
  for (const { userId, appliedOn } of applications ?? []) {
    if (isThisWeek(appliedOn, raidToday)) {
      weeklyCounts.set(userId, (weeklyCounts.get(userId) ?? 0) + 1);
    }
  }
  const memberStats: Record<string, { applicationsThisWeek: number | null; dailyStreak: number }> =
    Object.fromEntries(members.map((member) => [member.id, {
      applicationsThisWeek: applications === null ? null : weeklyCounts.get(member.id) ?? 0,
      dailyStreak: displayStreaks(member, today).dailyStreak,
    }]));
  const current = members.reduce(
    (count, member) => count + (member.isBot ? 0 : weeklyCounts.get(member.id) ?? 0),
    0,
  );
  const monday = mondayOf(raidToday);
  const nextMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
  return {
    membersCount: members.length,
    memberStats,
    raid: applications === null ? null : raidProgress(current, target),
    progressPercent: target > 0 ? Math.min(100, (current / target) * 100) : 0,
    daysLeft: daysUntil(toLocalDateString(nextMonday), raidToday),
  };
}
