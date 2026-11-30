// Every Supabase call for `xp_events` lives here (docs/07 §3), plus the `profiles` columns
// XP/level/streaks drive, `recomputeProfile` (docs/05 §4), and the one shared
// `activity_feed` writer other repos reuse for the feed items processEvent writes.

import { recomputeStreaksFromActiveDays } from '@/game/streaks';
import { PER_ENTRY_REASON_PREFIX, type XpLedgerEvent } from '@/game/xp';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';
import { toLocalDateString } from '@/utils/dates';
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
  | 'raid_complete';

export async function insertXpEvent(
  userId: string,
  amount: number,
  reason: string,
  userMissionId?: string,
  sourceId?: string,
): Promise<boolean> {
  // Older mission XP rows have random IDs. Check their mission link before inserting.
  if (userMissionId && await hasXpEvent(userId, 'user_mission_id', userMissionId)) return false;

  // Reuse the source UUID so concurrent inserts can never both win the primary key.
  const eventId = userMissionId ?? sourceId;
  const { error } = await supabase.from('xp_events').insert({
    ...(eventId ? { id: eventId } : {}),
    user_id: userId,
    amount,
    reason,
    user_mission_id: userMissionId ?? null,
  });

  if (error) {
    if (error.code === '23505' && eventId &&
      await hasXpEvent(userId, userMissionId ? 'user_mission_id' : 'id', eventId, sourceId ? reason : undefined)) {
      return false;
    }
    logSupabaseError('xpRepo.insertXpEvent', error);
    throw new UserFacingError('Could not save your XP. Check your connection and try again.');
  }
  return true;
}

async function hasXpEvent(
  userId: string,
  column: 'id' | 'user_mission_id',
  value: string,
  reason?: string,
): Promise<boolean> {
  let query = supabase.from('xp_events').select('id').eq('user_id', userId).eq(column, value);
  if (reason) query = query.eq('reason', reason);
  const { data, error } = await query.limit(1).maybeSingle();
  if (error) {
    logSupabaseError('xpRepo.hasXpEvent', error);
    throw new UserFacingError('Could not check your XP history. Check your connection and try again.');
  }
  return data !== null;
}

/** Claims the display receipt for a completed personal mission already paid by the database. */
export async function awardMissionXp(missionId: string): Promise<number> {
  const { data, error } = await supabase.rpc('award_mission_xp', { mission: missionId });
  if (error) {
    logSupabaseError('xpRepo.awardMissionXp', error);
    throw new UserFacingError('Could not save mission XP. Try again.');
  }
  return data as number;
}

export async function syncMyXp(): Promise<number> {
  const { data, error } = await supabase.rpc('sync_my_xp');

  if (error) {
    logSupabaseError('xpRepo.syncMyXp', error);
    throw new UserFacingError('Could not save your XP. Check your connection and try again.');
  }
  return data;
}

export type StreakFields = {
  dailyStreak: number;
  weeklyStreak: number;
  bestDailyStreak: number;
  bestWeeklyStreak: number;
  /** "YYYY-MM-DD" — today, per the update rule (docs/05 §4). */
  lastActiveDate: string;
};

export async function updateStreakFields(userId: string, fields: StreakFields): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({
      daily_streak: fields.dailyStreak,
      weekly_streak: fields.weeklyStreak,
      best_daily_streak: fields.bestDailyStreak,
      best_weekly_streak: fields.bestWeeklyStreak,
      last_active_date: fields.lastActiveDate,
    })
    .eq('id', userId);

  if (error) {
    logSupabaseError('xpRepo.updateStreakFields', error);
    throw new UserFacingError('Could not save your streak. Check your connection and try again.');
  }
}

/**
 * Sum of today's "Logged a(n) ..." XP already earned, for the 60/day per-entry cap
 * (docs/05 §2, src/game/xp.ts's `perEntryXp`). Scoped to just those reasons, not mission or
 * milestone XP, which don't count against this particular cap.
 */
export async function sumTodayPerEntryXp(userId: string, today: Date = new Date()): Promise<number> {
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const startOfTomorrow = new Date(startOfToday.getFullYear(), startOfToday.getMonth(), startOfToday.getDate() + 1);

  const { data, error } = await supabase
    .from('xp_events')
    .select('amount')
    .eq('user_id', userId)
    .gte('created_at', startOfToday.toISOString())
    .lt('created_at', startOfTomorrow.toISOString())
    .like('reason', `${PER_ENTRY_REASON_PREFIX}%`);

  if (error) {
    logSupabaseError('xpRepo.sumTodayPerEntryXp', error);
    throw new UserFacingError('Could not check your XP today. Check your connection and try again.');
  }

  return (data as { amount: number }[]).reduce((sum, row) => sum + row.amount, 0);
}

/**
 * How many xp_events rows with exactly `reason` were earned today — used for the review XP
 * daily cap (docs/05 §2: "max 3 rewarded reviews per day", src/game/xp.ts's `reviewXp`).
 */
export async function countTodayXpEventsWithReason(
  userId: string,
  reason: string,
  today: Date = new Date(),
): Promise<number> {
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const startOfTomorrow = new Date(startOfToday.getFullYear(), startOfToday.getMonth(), startOfToday.getDate() + 1);

  const { count, error } = await supabase
    .from('xp_events')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('reason', reason)
    .gte('created_at', startOfToday.toISOString())
    .lt('created_at', startOfTomorrow.toISOString());

  if (error) {
    logSupabaseError('xpRepo.countTodayXpEventsWithReason', error);
    throw new UserFacingError('Could not check your XP today. Check your connection and try again.');
  }

  return count ?? 0;
}

export async function listMyXpEvents(userId: string): Promise<XpLedgerEvent[]> {
  const events: XpLedgerEvent[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from('xp_events').select('amount, reason, created_at')
      .eq('user_id', userId).order('id').range(offset, offset + pageSize - 1);

    if (error) {
      logSupabaseError('xpRepo.listMyXpEvents', error);
      throw new UserFacingError('Could not read your XP history. Check your connection and try again.');
    }
    events.push(...data.map(({ amount, reason, created_at }) => ({ amount, reason, createdAt: created_at })));
    if (data.length < pageSize) return events;
  }
}

export function recomputeProfileFromXp(events: XpLedgerEvent[]) {
  const activeDays = events
    .filter(({ amount, reason }) => amount > 0 && !reason.startsWith('RAID_'))
    .map(({ createdAt }) => toLocalDateString(new Date(createdAt)));
  return {
    xpTotal: events.reduce((total, { amount }) => total + amount, 0),
    ...recomputeStreaksFromActiveDays(activeDays),
  };
}

/** Rebuilds XP, level and streaks from the saved ledger (docs/05 §4). */
export async function recomputeProfile(userId: string): Promise<void> {
  const streaks = recomputeProfileFromXp(await listMyXpEvents(userId));

  const { error: updateError } = await supabase
    .from('profiles')
    .update({
      daily_streak: streaks.dailyStreak,
      weekly_streak: streaks.weeklyStreak,
      best_daily_streak: streaks.bestDailyStreak,
      best_weekly_streak: streaks.bestWeeklyStreak,
      last_active_date: streaks.lastActiveDate,
    })
    .eq('id', userId);

  if (updateError) {
    logSupabaseError('xpRepo.recomputeProfile (write)', updateError);
    throw new UserFacingError('Could not recompute your profile. Check your connection and try again.');
  }
  await syncMyXp();
}

/**
 * Posts one `activity_feed` row. Shared by xpRepo and badgesRepo for the feed item types
 * `processEvent` writes (mission_completed, level_up, badge_earned) — best-effort, same as
 * `squadsRepo`'s feed posts: a failure here shouldn't undo XP that already saved.
 */
export async function postActivityFeedItem(
  squadId: string,
  actorId: string,
  type: Exclude<ActivityFeedType, 'raid_complete'>,
  message: string,
): Promise<void> {
  try {
    const { error } = await supabase.from('activity_feed').insert({ squad_id: squadId, actor_id: actorId, type, message });
    if (error) logSupabaseError('xpRepo.postActivityFeedItem', error);
  } catch (error) {
    logSupabaseError('xpRepo.postActivityFeedItem', error);
  }
}
