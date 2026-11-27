// Recommendation rules R1–R5 (docs/04 §4): decides which extra "recommended" missions a
// user sees next, based on their real numbers. Pure: no Supabase, no React (docs/07 §3) —
// the context layer builds UserStats and the existing-mission list, saves whatever this
// returns, and nothing else decides which recommended missions exist.

import { getMissionTemplate } from '@/game/catalog';
import type { UserStats } from '@/game/stats';

export type RuleId = 'R1' | 'R2' | 'R3' | 'R4' | 'R5';

export type Recommendation = {
  templateKey: string;
  ruleId: RuleId;
  /** Already filled in, e.g. "Response rate 6% from 18 applications – below 10%." */
  reason: string;
};

/** The minimal shape `recommend` needs from an existing `user_missions` row — a plain
 * `UserMission` (src/repo/missionsRepo.ts) satisfies this with no conversion needed. */
export type ExistingMission = {
  templateKey: string;
  status: 'locked' | 'available' | 'pending_approval' | 'completed';
  /** ISO timestamp, or null if not completed. */
  completedAt: string | null;
};

const COOLDOWN_DAYS = 7;
const MAX_UNCOMPLETED_RECOMMENDED = 3;

/** docs/04 §4: "max(3, round(weeklyHours / 2))" — one application takes about 2 hours. */
export function weeklyPace(weeklyHours: number): number {
  return Math.max(3, Math.round(weeklyHours / 2));
}

function pct(rate: number): number {
  return Math.round(rate * 100);
}

function isRecommendationTemplate(templateKey: string): boolean {
  return getMissionTemplate(templateKey)?.isRecommendation ?? false;
}

/** Guard rail 1 (docs/04 §4): don't create a template the user already has, uncompleted. */
function hasUncompletedOfKey(existing: ExistingMission[], templateKey: string): boolean {
  return existing.some((mission) => mission.templateKey === templateKey && mission.status !== 'completed');
}

/** Guard rail 2: don't re-create a template completed in the last 7 days. */
function completedWithinCooldown(existing: ExistingMission[], templateKey: string, now: Date): boolean {
  return existing.some((mission) => {
    if (mission.templateKey !== templateKey || mission.status !== 'completed' || !mission.completedAt) return false;
    const daysSince = (now.getTime() - new Date(mission.completedAt).getTime()) / (1000 * 60 * 60 * 24);
    return daysSince < COOLDOWN_DAYS;
  });
}

/**
 * Checks R1–R5 in priority order against `stats` and returns the new recommended missions
 * to create (docs/04 §4), applying all three guard rails: no duplicate uncompleted
 * template, a 7-day cooldown after completion, and a cap of 3 uncompleted recommended
 * missions at once — higher-priority rules fill the cap first. `existing` is read-only;
 * recommendations are never deleted here (guard rail 4 — that's simply never done).
 */
export function recommend(stats: UserStats, existing: ExistingMission[], now: Date = new Date()): Recommendation[] {
  const recommendations: Recommendation[] = [];
  let openSlots =
    MAX_UNCOMPLETED_RECOMMENDED -
    existing.filter((mission) => mission.status !== 'completed' && isRecommendationTemplate(mission.templateKey))
      .length;

  function tryAdd(templateKey: string, ruleId: RuleId, reason: string) {
    if (openSlots <= 0) return;
    if (hasUncompletedOfKey(existing, templateKey)) return;
    if (completedWithinCooldown(existing, templateKey, now)) return;
    recommendations.push({ templateKey, ruleId, reason });
    openSlots -= 1;
  }

  // R1 — low response rate.
  const r1Fires = stats.totalApplications >= 15 && stats.responseRate < 0.1;
  if (r1Fires) {
    const reason = `Response rate ${pct(stats.responseRate)}% from ${stats.totalApplications} applications – below 10%.`;
    tryAdd('REC_REWORK_RESUME', 'R1', reason);
    tryAdd('REC_GET_REFERRALS', 'R1', reason);
  }

  // R2 — interviewing but no offer yet.
  const r2Fires = stats.interviews >= 3 && stats.offers === 0;
  if (r2Fires) {
    const reason = `${stats.interviews} interviews, no offer yet – time to sharpen interview skills.`;
    tryAdd('REC_PRACTICE_BEHAVIORAL', 'R2', reason);
    tryAdd('REC_PRACTICE_CASE', 'R2', reason);
  }

  // R3 — not networking enough. The extra condition (stage ≥ 2 or 5+ applications) stops a
  // brand-new Stage-1 user with 0 chats from immediately being nagged about networking.
  const r3Fires = stats.coffeeChats < 2 && (stats.currentStage >= 2 || stats.totalApplications >= 5);
  if (r3Fires) {
    tryAdd(
      'REC_NETWORK_SPRINT',
      'R3',
      `Only ${stats.coffeeChats} coffee chats logged – referrals come from conversations.`,
    );
  }

  // R4 — behind this week's application pace.
  const pace = weeklyPace(stats.weeklyHours);
  const r4Fires = stats.currentStage >= 3 && stats.applicationsThisWeek < pace;
  if (r4Fires) {
    tryAdd(
      'REC_APPLICATION_PUSH',
      'R4',
      `${stats.applicationsThisWeek} applications this week; your pace is ${pace}.`,
    );
  }

  // R5 — on track; only when nothing above already flagged a problem.
  if (stats.totalApplications >= 15 && stats.responseRate >= 0.1 && !r1Fires && !r2Fires && !r3Fires && !r4Fires) {
    tryAdd('REC_STRETCH_ROLES', 'R5', `You're on track at ${pct(stats.responseRate)}% response rate – aim higher.`);
  }

  return recommendations;
}
