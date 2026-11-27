// Builds the UserStats object (docs/04 §3) from raw log rows + the profile. Pure function:
// no Supabase, no React (docs/07 §3) — the repo layer fetches the rows, this just adds them
// up. Used by the mission engine (Step 8) and the Stats tab (Step 10); Step 5 only needs it
// for its own unit tests plus whatever later steps build on top of it.

import { daysUntil, isThisWeek } from '@/utils/dates';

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

export function buildUserStats(rows: StatsRows, profile: StatsProfile, today: Date = new Date()): UserStats {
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
    currentStage: profile.currentStage,
    weeklyHours: profile.weeklyHours,
    targetRole: profile.targetRole,
    daysToTarget: profile.targetDate ? daysUntil(profile.targetDate, today) : 0,
  };
}
