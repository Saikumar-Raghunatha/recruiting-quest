// Every Supabase call for `xp_events` lives here (docs/07 §3), plus the `profiles` columns
// XP/level/streaks drive, `recomputeProfile` (docs/05 §4), and the one shared
// `activity_feed` writer other repos reuse for the feed items processEvent writes.

import { recomputeStreaksFromActiveDays } from '@/game/streaks';
import { levelFor, PER_ENTRY_REASON_PREFIX } from '@/game/xp';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';
import { toLocalDateString } from '@/utils/dates';

/** The `activity_feed.type` values this app writes (docs/02 §4.11's full CHECK list). */
export type ActivityFeedType =
  | 'mission_completed'
  | 'badge_earned'
  | 'level_up'
  | 'approval_requested'
  | 'approved'
  | 'rejected'
  | 'joined_squad'
  | 'application_logged';

export async function insertXpEvent(
  userId: string,
  amount: number,
  reason: string,
  userMissionId?: string,
  reviewRequestId?: string,
): Promise<boolean> {
  // Older mission XP rows have random IDs. Check their mission link before inserting.
  if (userMissionId && await hasXpEvent(userId, 'user_mission_id', userMissionId)) return false;

  // Reuse the source UUID so concurrent inserts can never both win the primary key.
  const eventId = userMissionId ?? reviewRequestId;
  const { error } = await supabase.from('xp_events').insert({
    ...(eventId ? { id: eventId } : {}),
    user_id: userId,
    amount,
    reason,
    user_mission_id: userMissionId ?? null,
  });

  if (error) {
    if (error.code === '23505' && eventId &&
      await hasXpEvent(userId, userMissionId ? 'user_mission_id' : 'id', eventId, reviewRequestId ? reason : undefined)) {
      return false;
    }
    logSupabaseError('xpRepo.insertXpEvent', error);
    throw new Error('Could not save your XP. Check your connection and try again.');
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
    throw new Error('Could not check your XP history. Check your connection and try again.');
  }
  return data !== null;
}

export async function updateXpAndLevel(userId: string, xpTotal: number, level: number): Promise<void> {
  const { error } = await supabase.from('profiles').update({ xp_total: xpTotal, level }).eq('id', userId);

  if (error) {
    logSupabaseError('xpRepo.updateXpAndLevel', error);
    throw new Error('Could not save your XP. Check your connection and try again.');
  }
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
    throw new Error('Could not save your streak. Check your connection and try again.');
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
    throw new Error('Could not check your XP today. Check your connection and try again.');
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
    throw new Error('Could not check your XP today. Check your connection and try again.');
  }

  return count ?? 0;
}

/** Every reason this user already has an xp_events row for (the raid "already paid" check). */
export async function listMyXpReasons(userId: string): Promise<string[]> {
  const { data, error } = await supabase.from('xp_events').select('reason').eq('user_id', userId);

  if (error) {
    logSupabaseError('xpRepo.listMyXpReasons', error);
    throw new Error('Could not check your XP history. Check your connection and try again.');
  }

  return (data as { reason: string }[]).map((row) => row.reason);
}

/**
 * Rebuilds `xp_total`, `level` and both streaks from scratch using every `xp_events` row
 * (docs/05 §4). Used after "Load sample history"/"Reset" (Step 11) — not wired to a button
 * yet, but correct and unit-tested (via `recomputeStreaksFromActiveDays`) now.
 */
export async function recomputeProfile(userId: string): Promise<void> {
  const { data, error } = await supabase.from('xp_events').select('amount, created_at').eq('user_id', userId);

  if (error) {
    logSupabaseError('xpRepo.recomputeProfile (read)', error);
    throw new Error('Could not recompute your profile. Check your connection and try again.');
  }

  const events = data as { amount: number; created_at: string }[];
  const xpTotal = events.reduce((sum, event) => sum + event.amount, 0);
  const level = levelFor(xpTotal);
  const activeDays = events.map((event) => toLocalDateString(new Date(event.created_at)));
  const streaks = recomputeStreaksFromActiveDays(activeDays);

  const { error: updateError } = await supabase
    .from('profiles')
    .update({
      xp_total: xpTotal,
      level,
      daily_streak: streaks.dailyStreak,
      weekly_streak: streaks.weeklyStreak,
      best_daily_streak: streaks.bestDailyStreak,
      best_weekly_streak: streaks.bestWeeklyStreak,
      last_active_date: streaks.lastActiveDate,
    })
    .eq('id', userId);

  if (updateError) {
    logSupabaseError('xpRepo.recomputeProfile (write)', updateError);
    throw new Error('Could not recompute your profile. Check your connection and try again.');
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
  type: ActivityFeedType,
  message: string,
): Promise<void> {
  const { error } = await supabase.from('activity_feed').insert({ squad_id: squadId, actor_id: actorId, type, message });

  if (error) {
    logSupabaseError('xpRepo.postActivityFeedItem', error);
    console.warn('Could not post to the activity feed:', error.message);
  }
}
