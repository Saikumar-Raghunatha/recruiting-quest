// XP and levels (docs/05 §2, §3). Pure logic only — no Supabase, no React (docs/07 §3).

import { getMissionTemplate, LEVELS } from './catalog';

/** The three log-entry actions that earn a small, capped amount of XP (docs/05 §2). */
export type PerEntryKind = 'application' | 'coffee_chat' | 'interview';

export const PER_ENTRY_XP: Record<PerEntryKind, number> = {
  application: 5,
  coffee_chat: 10,
  interview: 10,
};

/** Per-entry XP is capped at this much, in total, per local calendar day (docs/05 §2). */
export const PER_ENTRY_DAILY_CAP = 60;

/**
 * Every "Logged a(n) ..." xp_events row uses a reason starting with this (xpRepo queries
 * on it to find today's per-entry total for the cap). Kept here as the one source of truth
 * for both the cap logic and the reason text, so they can't drift apart.
 */
export const PER_ENTRY_REASON_PREFIX = 'Logged a';

export const PER_ENTRY_REASON: Record<PerEntryKind, string> = {
  application: 'Logged an application',
  coffee_chat: 'Logged a coffee chat',
  interview: 'Logged an interview',
};

/**
 * XP for one log entry of `kind`, given how much per-entry XP was already earned today
 * (`xpAlreadyEarnedToday`). Never pushes the day's per-entry total past the cap.
 */
export function perEntryXp(kind: PerEntryKind, xpAlreadyEarnedToday: number): number {
  const base = PER_ENTRY_XP[kind];
  const remaining = PER_ENTRY_DAILY_CAP - xpAlreadyEarnedToday;
  return Math.max(0, Math.min(base, remaining));
}

/** The XP a mission pays once completed/approved, from its catalog template (docs/05 §2). */
export function xpForMission(templateKey: string): number {
  return getMissionTemplate(templateKey)?.xp ?? 0;
}

/** The level for a given `xp_total` (docs/05 §3) — the highest level whose threshold is met. */
export function levelFor(xpTotal: number): number {
  let level = LEVELS[0].level;
  for (const entry of LEVELS) {
    if (xpTotal >= entry.xpNeeded) level = entry.level;
  }
  return level;
}

export type LevelProgress = {
  level: number;
  title: string;
  /** XP earned since reaching this level. */
  xpIntoLevel: number;
  /** XP needed to go from this level to the next; 0 at the max level. */
  xpSpanToNext: number;
  /** The next level's title, or null at the max level. */
  nextLevelTitle: string | null;
};

/** "Lv 3 Connector · 120 / 200 XP to Lv 4" (docs/05 §3) — the pieces the HeaderBar needs. */
export function progressWithinLevel(xpTotal: number): LevelProgress {
  const level = levelFor(xpTotal);
  const current = LEVELS.find((entry) => entry.level === level)!;
  const next = LEVELS.find((entry) => entry.level === level + 1);

  return {
    level,
    title: current.title,
    xpIntoLevel: xpTotal - current.xpNeeded,
    xpSpanToNext: next ? next.xpNeeded - current.xpNeeded : 0,
    nextLevelTitle: next ? next.title : null,
  };
}
