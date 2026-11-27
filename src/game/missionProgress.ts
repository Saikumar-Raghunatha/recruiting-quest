// How a log_count mission's progress is counted (docs/04 §2). Pure: the repo layer fetches
// the right rows for a mission's logKind (docs/02 §4.6–4.8) and passes just their
// created_at timestamps in; this only applies the base/recommended counting rule.

/** The minimal shape needed from a `user_missions` row to count its progress. */
export type ProgressMission = {
  source: 'base' | 'recommended';
  /** ISO timestamp — the cutoff for a recommended mission's "new entries only" rule. */
  createdAt: string;
  targetCount: number;
};

/**
 * How many of `entryCreatedAts` count toward `mission`'s target:
 * - base missions count every entry.
 * - recommended missions count only entries created at/after the mission itself
 *   (`entry.created_at >= mission.created_at`), so "2 more coffee chats" means new ones.
 */
export function countQualifyingEntries(mission: ProgressMission, entryCreatedAts: string[]): number {
  if (mission.source === 'base') return entryCreatedAts.length;
  return entryCreatedAts.filter((createdAt) => createdAt >= mission.createdAt).length;
}

/** True once `countQualifyingEntries(...)` has reached the mission's target_count. */
export function hasReachedTarget(mission: ProgressMission, entryCreatedAts: string[]): boolean {
  return countQualifyingEntries(mission, entryCreatedAts) >= mission.targetCount;
}
