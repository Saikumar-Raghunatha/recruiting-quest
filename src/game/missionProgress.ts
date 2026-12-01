// Counts log entries and résumé tailoring notes toward a mission (docs/04 §2).

import { applicationCounts } from './application';
import { toLocalDateString } from '@/utils/dates';

export const APPLICATION_TAILORING_MISSION = 'S3_APPLICATIONS_10';
export const APPLICATION_TAILORING_TARGET = 3;

export type LogProgressEntry = { createdAt: string; chatDate?: string; tailoringNote?: string | null };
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
  today = new Date(),
): LogProgress {
  if (mission.templateKey === APPLICATION_TAILORING_MISSION) {
    const { totalApplications: count, tailoredApplications: tailored } = applicationCounts(
      entries.map(({ tailoringNote }) => ({ tailoringNote: tailoringNote ?? null })),
    );
    return { count, tailored, reachedTarget: count >= mission.targetCount && tailored >= APPLICATION_TAILORING_TARGET };
  }

  const localDay = toLocalDateString(today);
  const count = countQualifyingEntries(mission, entries
    .filter(({ chatDate }) => !chatDate || chatDate <= localDay)
    .map(({ createdAt }) => createdAt));
  return { count, tailored: null, reachedTarget: count >= mission.targetCount };
}

export function applicationWorkRemaining(count: number, tailored: number, applicationTarget: number): string | null {
  const applications = applicationTarget - count;
  const notes = APPLICATION_TAILORING_TARGET - tailored;
  const remaining: string[] = [];
  if (applications > 0) remaining.push(`${applications} more application${applications === 1 ? '' : 's'}`);
  if (notes > 0) remaining.push(`${notes} ${applications > 0 ? '' : 'more '}tailoring note${notes === 1 ? '' : 's'}`);
  return remaining.length > 0 ? `${remaining.join(' and ')} to go` : null;
}
