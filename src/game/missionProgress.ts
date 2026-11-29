// Counts log entries and résumé tailoring notes toward a mission (docs/04 §2).

export const APPLICATION_TAILORING_MISSION = 'S3_APPLICATIONS_10';
export const APPLICATION_TAILORING_TARGET = 3;

export type LogProgressEntry = { createdAt: string; tailoringNote?: string | null };
export type LogProgress = { count: number; tailored: number | null; reachedTarget: boolean };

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

export function getLogProgress(
  mission: ProgressMission & { templateKey: string },
  entries: LogProgressEntry[],
): LogProgress {
  const count = countQualifyingEntries(mission, entries.map((entry) => entry.createdAt));
  const tailored = mission.templateKey === APPLICATION_TAILORING_MISSION
    ? entries.filter((entry) => Boolean(entry.tailoringNote?.trim())).length
    : null;
  return {
    count,
    tailored,
    reachedTarget: count >= mission.targetCount && (tailored === null || tailored >= APPLICATION_TAILORING_TARGET),
  };
}
