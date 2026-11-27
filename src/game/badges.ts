// newBadges(): checks the 8 badge conditions (docs/05 §5) against the user's current
// numbers and returns only the ones not already earned. Pure logic only — no Supabase, no
// React (docs/07 §3); the caller supplies every number/flag it needs.

/** The count-based and mission-completion facts newBadges needs (docs/05 §5). */
export type BadgeStats = {
  totalApplications: number;
  coffeeChats: number;
  /** True once S4_REAL_INTERVIEW has been approved. */
  realInterviewApproved: boolean;
  /** True once S5_LOG_OUTCOME has been approved. */
  offerApproved: boolean;
  /** Approvals reviewed (approve or reject) — always 0 until Step 7 builds review counting. */
  reviewsCompleted: number;
};

/** The streak fields newBadges needs — these live on `profiles` (docs/02 §4.2). */
export type BadgeProfile = {
  dailyStreak: number;
  weeklyStreak: number;
};

/** Every badge key this condition list can award, paired with whether it's currently true. */
function badgeConditions(stats: BadgeStats, profile: BadgeProfile): { key: string; met: boolean }[] {
  return [
    { key: 'FIRST_APPLICATION', met: stats.totalApplications >= 1 },
    { key: 'NETWORKER', met: stats.coffeeChats >= 3 },
    { key: 'TEN_APPS_CLUB', met: stats.totalApplications >= 10 },
    { key: 'FIRST_INTERVIEW', met: stats.realInterviewApproved },
    { key: 'SQUAD_HELPER', met: stats.reviewsCompleted >= 3 },
    { key: 'ON_FIRE', met: profile.dailyStreak >= 7 },
    { key: 'STEADY', met: profile.weeklyStreak >= 4 },
    { key: 'OFFER_UNLOCKED', met: stats.offerApproved },
  ];
}

/**
 * Badge keys that are met right now but aren't in `alreadyEarned` yet — exactly the ones to
 * award this check (docs/05 §5: "Checked after every XP event by a pure function").
 */
export function newBadges(stats: BadgeStats, profile: BadgeProfile, alreadyEarned: string[]): string[] {
  const earned = new Set(alreadyEarned);
  return badgeConditions(stats, profile)
    .filter((candidate) => candidate.met && !earned.has(candidate.key))
    .map((candidate) => candidate.key);
}
