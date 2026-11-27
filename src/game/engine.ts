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

/**
 * A change to apply to a mission that already exists (docs/04 §4 guard rail 4). `reason`
 * is present when the reason line itself needs to change; `ruleId` is present when the
 * mission's stored `rule_id` is missing (saved before that column existed) and needs
 * backfilling from its template key. Either, or both, can be set.
 */
export type ReasonUpdate = {
  missionId: string;
  reason?: string;
  ruleId?: RuleId;
};

/** The minimal shape `recommend`/`refreshReasons` need from an existing `user_missions`
 * row — a plain `UserMission` (src/repo/missionsRepo.ts) satisfies this with no
 * conversion needed. */
export type ExistingMission = {
  id: string;
  templateKey: string;
  status: 'locked' | 'available' | 'pending_approval' | 'completed';
  /** ISO timestamp, or null if not completed. */
  completedAt: string | null;
  reason: string | null;
  /** Which rule created this mission, from the stored `rule_id` column — null for a
   * mission saved before that column existed (or any base mission). `refreshReasons`
   * falls back to deriving it from `templateKey` and backfills the column either way. */
  ruleId: RuleId | null;
};

const COOLDOWN_DAYS = 7;
const MAX_UNCOMPLETED_RECOMMENDED = 3;

/** Every rule, in priority order, with the template(s) it creates (docs/04 §4). A new
 * recommendation stores which rule made it (`Recommendation.ruleId`, saved to
 * `user_missions.rule_id`); this map is the fallback for rows saved before that column
 * existed — a template key belongs to exactly one rule, so it's still a reliable source
 * to backfill from (see PROGRESS.md "Fix: recommendation reason refresh for older
 * missions"). */
const RULE_TEMPLATES: Record<RuleId, string[]> = {
  R1: ['REC_REWORK_RESUME', 'REC_GET_REFERRALS'],
  R2: ['REC_PRACTICE_BEHAVIORAL', 'REC_PRACTICE_CASE'],
  R3: ['REC_NETWORK_SPRINT'],
  R4: ['REC_APPLICATION_PUSH'],
  R5: ['REC_STRETCH_ROLES'],
};

const RULE_ORDER: RuleId[] = ['R1', 'R2', 'R3', 'R4', 'R5'];

const TEMPLATE_RULE: Record<string, RuleId> = Object.fromEntries(
  RULE_ORDER.flatMap((ruleId) => RULE_TEMPLATES[ruleId].map((templateKey) => [templateKey, ruleId])),
);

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

type RuleEvaluation = { fires: boolean; reason: string };

/** Checks every rule's condition once and builds its current (live) reason line, shared
 * by `recommend()` (deciding what's new) and `refreshReasons()` (deciding what's stale). */
function evaluateRules(stats: UserStats): Record<RuleId, RuleEvaluation> {
  const pace = weeklyPace(stats.weeklyHours);

  const r1Fires = stats.totalApplications >= 15 && stats.responseRate < 0.1;
  const r2Fires = stats.interviews >= 3 && stats.offers === 0;
  // R3's extra condition (stage ≥ 2 or 5+ applications) stops a brand-new Stage-1 user
  // with 0 chats from immediately being nagged about networking.
  const r3Fires = stats.coffeeChats < 2 && (stats.currentStage >= 2 || stats.totalApplications >= 5);
  const r4Fires = stats.currentStage >= 3 && stats.applicationsThisWeek < pace;
  const r5Fires =
    stats.totalApplications >= 15 && stats.responseRate >= 0.1 && !r1Fires && !r2Fires && !r3Fires && !r4Fires;

  return {
    R1: {
      fires: r1Fires,
      reason: `Response rate ${pct(stats.responseRate)}% from ${stats.totalApplications} applications – below 10%.`,
    },
    R2: {
      fires: r2Fires,
      reason: `${stats.interviews} interviews, no offer yet – time to sharpen interview skills.`,
    },
    R3: {
      fires: r3Fires,
      reason: `Only ${stats.coffeeChats} coffee chats logged – referrals come from conversations.`,
    },
    R4: {
      fires: r4Fires,
      reason: `${stats.applicationsThisWeek} applications this week; your pace is ${pace}.`,
    },
    R5: {
      fires: r5Fires,
      reason: `You're on track at ${pct(stats.responseRate)}% response rate – aim higher.`,
    },
  };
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
 * to create (docs/04 §4), applying all three "new mission" guard rails: no duplicate
 * uncompleted template, a 7-day cooldown after completion, and a cap of 3 uncompleted
 * recommended missions at once — higher-priority rules fill the cap first. `existing` is
 * read-only; nothing is ever removed here (guard rail 4 — see `refreshReasons` below for
 * how a stale reason is handled instead of a deletion).
 */
export function recommend(stats: UserStats, existing: ExistingMission[], now: Date = new Date()): Recommendation[] {
  const rules = evaluateRules(stats);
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

  for (const ruleId of RULE_ORDER) {
    const rule = rules[ruleId];
    if (!rule.fires) continue;
    for (const templateKey of RULE_TEMPLATES[ruleId]) {
      tryAdd(templateKey, ruleId, rule.reason);
    }
  }

  return recommendations;
}

const FROZEN_PREFIX = 'Recommended ';

function isFrozenReason(reason: string): boolean {
  return reason.startsWith(FROZEN_PREFIX);
}

const MONTH_ABBREVIATIONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A short, locale-independent date like "Jun 15" — no date library (docs/07 §4). */
function shortDate(date: Date): string {
  return `${MONTH_ABBREVIATIONS[date.getMonth()]} ${date.getDate()}`;
}

/** One past-tense rewrite per rule's reason template, matched by the exact wording
 * `evaluateRules` produces for that rule. The dynamic numbers are pulled back out of the
 * stored (stale) reason — current stats can't be used, since the rule no longer fires. */
const PAST_TENSE_REWRITES: { pattern: RegExp; toPast: (match: RegExpMatchArray) => string }[] = [
  {
    pattern: /^Response rate (\d+)% from (\d+) applications – below 10%\.$/,
    toPast: (match) => `Response rate was ${match[1]}% from ${match[2]} applications, below 10%.`,
  },
  {
    pattern: /^(\d+) interviews, no offer yet – time to sharpen interview skills\.$/,
    toPast: (match) => `${match[1]} interviews logged with no offer at the time – interview skills needed sharpening.`,
  },
  {
    pattern: /^Only (\d+) coffee chats logged – referrals come from conversations\.$/,
    toPast: (match) => `Only ${match[1]} coffee chats had been logged – referrals come from conversations.`,
  },
  {
    pattern: /^(\d+) applications this week; your pace is (\d+)\.$/,
    toPast: (match) => `${match[1]} applications that week, behind the pace of ${match[2]}.`,
  },
  {
    pattern: /^You're on track at (\d+)% response rate – aim higher\.$/,
    toPast: (match) => `Was on track at ${match[1]}% response rate.`,
  },
];

function toPastTense(reason: string): string {
  for (const { pattern, toPast } of PAST_TENSE_REWRITES) {
    const match = reason.match(pattern);
    if (match) return toPast(match);
  }
  // Defensive fallback — every reason this engine ever writes matches one of the patterns
  // above, so this only runs if a reason was hand-edited outside the engine.
  return reason;
}

function freezeReason(reason: string, now: Date): string {
  return `${FROZEN_PREFIX}${shortDate(now)}: ${toPastTense(reason)}`;
}

/**
 * Guard rail 4 (docs/04 §4): recommendations are never deleted automatically, but their
 * reason line shouldn't go stale either. For every **uncompleted** recommended mission,
 * using whichever rule created it — its stored `ruleId`, or (if that's missing, e.g. a
 * mission saved before the `rule_id` column existed) the one derived from its template
 * key, which also gets backfilled onto the row so future runs don't need the fallback:
 * - if the rule **still fires**, its reason is replaced with the current numbers;
 * - if the rule **no longer fires**, its reason is frozen **once**, as
 *   `"Recommended <short date>: <original reason, past tense>"` — an already-frozen
 *   reason (one that already starts with "Recommended ") is left untouched, so the freeze
 *   date doesn't keep moving every time the engine runs.
 * If a frozen mission's rule starts firing again later, its reason resumes live updates —
 * the "only once" rule applies to writing the frozen text, not to recovering from it.
 * Returns only the missions that actually need a change.
 */
export function refreshReasons(stats: UserStats, existing: ExistingMission[], now: Date = new Date()): ReasonUpdate[] {
  const rules = evaluateRules(stats);
  const updates: ReasonUpdate[] = [];

  for (const mission of existing) {
    if (mission.status === 'completed') continue;

    const derivedRuleId = TEMPLATE_RULE[mission.templateKey];
    if (!derivedRuleId) continue; // not a recommendation template (e.g. a base mission)

    const needsRuleIdBackfill = mission.ruleId === null;
    const ruleId = mission.ruleId ?? derivedRuleId;
    const rule = rules[ruleId];

    let reason: string | undefined;
    if (rule.fires) {
      if (mission.reason !== rule.reason) reason = rule.reason;
    } else if (mission.reason && !isFrozenReason(mission.reason)) {
      reason = freezeReason(mission.reason, now);
    }

    if (reason !== undefined || needsRuleIdBackfill) {
      updates.push({
        missionId: mission.id,
        ...(reason !== undefined ? { reason } : {}),
        ...(needsRuleIdBackfill ? { ruleId: derivedRuleId } : {}),
      });
    }
  }

  return updates;
}
