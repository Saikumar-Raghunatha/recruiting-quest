// Every Supabase call for the `squads` table (plus the activity feed posts that go with
// creating/joining one) lives here (docs/07 §3).

import { getMyProfile } from '@/repo/profilesRepo';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';
import { mondayOf, toLocalDateString } from '@/utils/dates';

/** One row from `squads` (docs/02 §4.1), converted to camelCase. */
export type Squad = {
  id: string;
  name: string;
  inviteCode: string;
  maxSize: number;
  weeklyRaidTarget: number;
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

  const { error } = await supabase.from('activity_feed').insert({
    squad_id: squadId,
    actor_id: actorId,
    type: 'joined_squad',
    message: `${name} joined the squad 🎉`,
  });

  if (error) {
    logSupabaseError('squadsRepo.postJoinedSquadActivity', error);
    console.warn('Could not post to the activity feed:', error.message);
  }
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
export async function createSquad(name: string): Promise<Squad> {
  const { data, error } = await supabase.rpc('create_squad', { squad_name: name });

  if (error) {
    if (error.message === 'ALREADY_IN_SQUAD') {
      throw new Error("You're already in a squad.");
    }
    logSupabaseError('squadsRepo.createSquad', error);
    throw new Error('Could not create your squad. Check your connection and try again.');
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
      throw new Error('Code not found.');
    }
    if (error.message.startsWith('SQUAD_FULL')) {
      const maxSize = error.message.split(':')[1] ?? '?';
      throw new Error(`Squad is full (${maxSize}/${maxSize}).`);
    }
    logSupabaseError('squadsRepo.joinSquad', error);
    throw new Error('Could not join that squad. Check your connection and try again.');
  }

  const squad = toSquad(data as SquadRow);
  await postJoinedSquadActivity(squad.id, userId);
  return squad;
}

/** The signed-in user's own squad row (docs/02 §4.1) — null only if they're not in one yet. */
export async function getSquad(squadId: string): Promise<Squad | null> {
  const { data, error } = await supabase.from('squads').select('*').eq('id', squadId).maybeSingle();

  if (error) {
    logSupabaseError('squadsRepo.getSquad', error);
    throw new Error('Could not load your squad. Check your connection and try again.');
  }

  return data ? toSquad(data as SquadRow) : null;
}

/** The squad's current-week application dates, visible through the existing RLS policy. */
export async function listSquadWeekApplications(memberIds: string[], today: Date) {
  if (memberIds.length === 0) return [];

  const monday = mondayOf(today);
  const nextMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
  const applications: { userId: string; appliedOn: string }[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from('applications')
      .select('user_id, applied_on')
      .in('user_id', memberIds)
      .gte('applied_on', toLocalDateString(monday))
      .lt('applied_on', toLocalDateString(nextMonday))
      .order('id')
      .range(offset, offset + pageSize - 1);

    if (error) {
      logSupabaseError('squadsRepo.listSquadWeekApplications', error);
      throw new Error('Could not load this week’s squad applications. Try again.');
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
    throw new Error('Could not check the raid reward. Pull down to try again.');
  }
  return data;
}
