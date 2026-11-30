// Every Supabase call for the `squads` table (plus the activity feed posts that go with
// creating/joining one) lives here (docs/07 §3).

import { raidCalendarDay } from '@/game/raid';
import { postActivityFeedItem } from '@/repo/xpRepo';
import { getMyProfile } from '@/repo/profilesRepo';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';
import { mondayOf, toLocalDateString } from '@/utils/dates';
import { UserFacingError } from '@/utils/userFacingError';

/** One row from `squads` (docs/02 §4.1), converted to camelCase. */
export type Squad = {
  id: string;
  name: string;
  inviteCode: string;
  maxSize: number;
  weeklyRaidTarget: number;
  nextWeeklyGoal: { weekStart: string; target: number } | null;
  createdBy: string;
  createdAt: string;
};

/** The raw shape Supabase returns: snake_case columns, exactly as in schema.sql. */
type SquadRow = {
  id: string;
  name: string;
  invite_code: string;
  max_size: number;
  weekly_raid_target: number;
  next_weekly_goal?: { week_start: string; target: number } | null;
  created_by: string;
  created_at: string;
};

function toSquad(row: SquadRow): Squad {
  return {
    id: row.id,
    name: row.name,
    inviteCode: row.invite_code,
    maxSize: row.max_size,
    weeklyRaidTarget: row.weekly_raid_target,
    nextWeeklyGoal: row.next_weekly_goal ? {
      weekStart: row.next_weekly_goal.week_start,
      target: row.next_weekly_goal.target,
    } : null,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

/**
 * Posts "<name> joined the squad 🎉" to the feed after joinSquad(). Best-effort: a
 * failure here shouldn't undo an already-successful join, so it's logged, not thrown.
 * (createSquad's own feed post is done inside the create_squad() RPC itself, below.)
 */
async function postJoinedSquadActivity(squadId: string, actorId: string): Promise<void> {
  const profile = await getMyProfile(actorId).catch(() => null);
  const name = profile?.displayName?.trim() || 'A new squadmate';
  await postActivityFeedItem(squadId, actorId, 'joined_squad', `${name} joined the squad 🎉`);
}

/**
 * Creates a new squad via the create_squad() RPC (docs/02 §6). A plain client-side INSERT
 * doesn't work here: squads_select only lets a member read a squad, and right after the
 * INSERT the creator's own profiles.squad_id isn't set yet, so the follow-up SELECT needed
 * to hand the new row back to the app would see zero rows. create_squad() does the whole
 * flow server-side instead — generates the invite code, inserts the squad, sets the
 * caller's squad_id, and posts the "started the squad" feed item — with elevated rights,
 * so RLS never blocks it. docs/03 #5: "Create a squad".
 */
export async function createSquad(name: string, weeklyGoal: number, maxSize: number): Promise<Squad> {
  const { data, error } = await supabase.rpc('create_squad', {
    squad_name: name, weekly_goal: weeklyGoal, squad_max_size: maxSize,
  });

  if (error) {
    if (error.message === 'ALREADY_IN_SQUAD') {
      throw new UserFacingError("You're already in a squad.");
    }
    logSupabaseError('squadsRepo.createSquad', error);
    throw new UserFacingError('Could not create your squad. Check your connection and try again.');
  }

  return toSquad(data as SquadRow);
}

/**
 * Joins an existing squad by its invite code via the join_squad() RPC (docs/02 §6 — a
 * user with no squad yet can't SELECT any squad row, so this runs with elevated rights
 * on the database side instead). Throws "Code not found." / "Squad is full (n/n)." for
 * the two named errors the RPC raises, or a generic message for anything else.
 */
export async function joinSquad(code: string, userId: string): Promise<Squad> {
  const { data, error } = await supabase.rpc('join_squad', { code });

  if (error) {
    if (error.message === 'CODE_NOT_FOUND') {
      throw new UserFacingError('Code not found.');
    }
    if (error.message.startsWith('SQUAD_FULL')) {
      const maxSize = error.message.split(':')[1] ?? '?';
      throw new UserFacingError(`Squad is full (${maxSize}/${maxSize}).`);
    }
    logSupabaseError('squadsRepo.joinSquad', error);
    throw new UserFacingError('Could not join that squad. Check your connection and try again.');
  }

  const squad = toSquad(data as SquadRow);
  await postJoinedSquadActivity(squad.id, userId);
  return squad;
}

/** The signed-in user's own squad row (docs/02 §4.1) — null only if they're not in one yet. */
export async function getSquad(squadId: string, raidToday = raidCalendarDay()): Promise<Squad | null> {
  const { data, error } = await supabase.rpc('get_squad_settings', {
    squad_id: squadId, week_start: toLocalDateString(mondayOf(raidToday)),
  });

  if (error) {
    logSupabaseError('squadsRepo.getSquad', error);
    throw new UserFacingError('Could not load your squad. Check your connection and try again.');
  }

  return data ? toSquad(data as SquadRow) : null;
}

/** Saves capacity immediately and optionally schedules a new goal. */
export async function updateSquadSettings(squadId: string, maxSize: number, weeklyGoal: number | null) {
  const { error } = await supabase.rpc('update_squad_settings', {
    squad_id: squadId, squad_max_size: maxSize, weekly_goal: weeklyGoal,
  });

  if (error) {
    if (error.message === 'SQUAD_CREATOR_REQUIRED') {
      throw new UserFacingError('Only the squad creator can edit settings.');
    }
    if (error.message.startsWith('MAX_SIZE_BELOW_MEMBERS:')) {
      const count = error.message.split(':')[1];
      throw new UserFacingError(`Max squad size cannot be below the current member count (${count}).`);
    }
    logSupabaseError('squadsRepo.updateSquadSettings', error);
    throw new UserFacingError('Could not save squad settings. Check your connection and try again.');
  }
}

/** The squad's current-week application dates, visible through the existing RLS policy. */
export async function listSquadWeekApplications(squadId: string, today: Date) {
  const monday = mondayOf(today);
  const nextMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
  const applications: { userId: string; appliedOn: string }[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from('applications')
      .select('user_id, applied_on, profiles!inner(squad_id)')
      .eq('profiles.squad_id', squadId)
      .gte('applied_on', toLocalDateString(monday))
      .lt('applied_on', toLocalDateString(nextMonday))
      .order('id')
      .range(offset, offset + pageSize - 1);

    if (error) {
      logSupabaseError('squadsRepo.listSquadWeekApplications', error);
      throw new UserFacingError('Could not load this week’s squad applications. Try again.');
    }
    for (const row of data) applications.push({ userId: row.user_id, appliedOn: row.applied_on });
    if (data.length < pageSize) return applications;
  }
}

/** Returns XP newly credited to the caller. The database awards the whole squad. */
export async function claimWeeklyRaid(squadId: string): Promise<number> {
  const { data, error } = await supabase.rpc('claim_weekly_raid', { raid_squad_id: squadId });
  if (error) {
    logSupabaseError('squadsRepo.claimWeeklyRaid', error);
    throw new UserFacingError('Could not check the raid reward. Pull down to try again.');
  }
  return data;
}
