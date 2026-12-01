// Every Supabase call for `xp_events` lives here (docs/07 §3), plus the `profiles` columns
// XP, level, and streaks drive, and the one shared
// `activity_feed` writer other repos reuse for the feed items processEvent writes.

import { buildStreakHistory, type StreakHistory } from '@/game/streaks';
import type { XpLedgerEvent } from '@/game/xp';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError } from '@/utils/userFacingError';

/** The `activity_feed.type` values this app writes (docs/02 §4.11's full CHECK list). */
export type ActivityFeedType =
  | 'mission_completed'
  | 'badge_earned'
  | 'level_up'
  | 'approval_requested'
  | 'approved'
  | 'rejected'
  | 'joined_squad'
  | 'application_logged'
  | 'interview_logged'
  | 'raid_complete'
  | 'cheer'
  | 'lead_shared'
  | 'referral_sent';

export async function awardReviewXp(squadId: string, requestId: string): Promise<number> {
  const { data, error } = await supabase.rpc('award_my_review_xp', {
    target_squad: squadId, request_id: requestId, local_zone: localStreakTimeZone(),
  });
  if (error) {
    logSupabaseError('xpRepo.awardReviewXp', error);
    throw new UserFacingError('Could not save your XP. Try again.');
  }
  return data as number;
}

export async function awardMissionXp(missionId: string, squadId: string): Promise<number> {
  const { data, error } = await supabase.rpc('award_mission_xp', { mission: missionId, target_squad: squadId });
  if (error) {
    logSupabaseError('xpRepo.awardMissionXp', error);
    throw new UserFacingError('Could not save mission XP. Try again.');
  }
  return data as number;
}

export async function isMissionXpShared(userId: string, squadId: string, missionId: string): Promise<boolean> {
  const { data, error } = await supabase.from('xp_events').select('id')
    .eq('user_id', userId).eq('squad_id', squadId).eq('user_mission_id', missionId).eq('shared', true)
    .limit(1).maybeSingle();
  return !error && data !== null;
}

export async function hasPrivateProgress(squadId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('has_private_membership_progress', { target_squad: squadId });
  return Boolean(error || data);
}

export async function syncMyXp(squadId: string): Promise<number> {
  const { data, error } = await supabase.rpc('sync_my_xp', { target_squad: squadId });

  if (error) {
    logSupabaseError('xpRepo.syncMyXp', error);
    throw new UserFacingError('Could not save your XP. Check your connection and try again.');
  }
  return data;
}

type StreakSnapshot = { active_days: string[]; frozen_days: string[] };

function localStreakTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

async function getMyStreakSnapshot(squadId: string, localZone: string): Promise<StreakSnapshot> {
  const { data, error } = await supabase.rpc('my_streak_snapshot', { target_squad: squadId, local_zone: localZone });
  if (error) {
    logSupabaseError('xpRepo.getMyStreakSnapshot', error);
    throw new UserFacingError('Could not refresh your streak. Try again.');
  }
  return data as StreakSnapshot;
}

export async function getMyStreakDays(squadId: string) {
  return getMyStreakSnapshot(squadId, localStreakTimeZone());
}

export async function getMyStreak(squadId: string, today = new Date()): Promise<StreakHistory> {
  const snapshot = await getMyStreakDays(squadId);
  return buildStreakHistory(snapshot.active_days, snapshot.frozen_days, today);
}

export async function syncMyStreak(squadId: string, awardMilestones = true) {
  const localZone = localStreakTimeZone();
  for (let attempt = 0; attempt < 2; attempt++) {
    const snapshot = await getMyStreakSnapshot(squadId, localZone);
    const streak = buildStreakHistory(snapshot.active_days, snapshot.frozen_days);
    const { data, error } = await supabase.rpc('sync_my_streak', {
      target_squad: squadId, local_zone: localZone,
      observed: snapshot,
      award_milestones: awardMilestones,
    });
    if (!error) return { streak, xpAwarded: data as number };
    if (error.code !== '40001' || attempt === 1) {
      logSupabaseError('xpRepo.syncMyStreak', error);
      throw new UserFacingError('Could not save your streak. Try again.');
    }
  }
  throw new UserFacingError('Could not save your streak. Try again.');
}

export async function useMyStreakFreeze(squadId: string): Promise<void> {
  const { error } = await supabase.rpc('use_my_streak_freeze', { target_squad: squadId, local_zone: localStreakTimeZone() });
  if (error?.message === 'STREAK_FREEZE_UNAVAILABLE') {
    throw new UserFacingError('A freeze is no longer available for yesterday.');
  }
  if (error) {
    logSupabaseError('xpRepo.useMyStreakFreeze', error);
    throw new UserFacingError('Could not save your streak freeze. Try again.');
  }
}

/**
 * Sum of today's "Logged a(n) ..." XP already earned, for the 60/day per-entry cap
 * (docs/05 §2, src/game/xp.ts's `perEntryXp`). Scoped to just those reasons, not mission or
 * milestone XP, which don't count against this particular cap.
 */
export async function listMyXpEvents(userId: string, squadId: string): Promise<XpLedgerEvent[]> {
  const events: XpLedgerEvent[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from('xp_events').select('amount, reason, created_at')
      .eq('user_id', userId).eq('squad_id', squadId).order('id').range(offset, offset + pageSize - 1);

    if (error) {
      logSupabaseError('xpRepo.listMyXpEvents', error);
      throw new UserFacingError('Could not read your XP history. Check your connection and try again.');
    }
    events.push(...data.map(({ amount, reason, created_at }) => ({ amount, reason, createdAt: created_at })));
    if (data.length < pageSize) return events;
  }
}

/**
 * Posts one `activity_feed` row. Shared by xpRepo and badgesRepo for the feed item types
 * `processEvent` writes (mission_completed, level_up, badge_earned) — best-effort, same as
 * `squadsRepo`'s feed posts: a failure here shouldn't undo XP that already saved.
 */
export async function postActivityFeedItem(
  squadId: string,
  actorId: string,
  type: Exclude<ActivityFeedType, 'raid_complete' | 'cheer' | 'referral_sent'>,
  message: string,
): Promise<void> {
  try {
    const { error } = await supabase.from('activity_feed').insert({ squad_id: squadId, actor_id: actorId, type, message });
    if (error) logSupabaseError('xpRepo.postActivityFeedItem', error);
  } catch (error) {
    logSupabaseError('xpRepo.postActivityFeedItem', error);
  }
}
