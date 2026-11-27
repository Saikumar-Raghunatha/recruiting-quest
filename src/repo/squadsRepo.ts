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

/**
 * Total applications logged this week by every human member of `squadId` (docs/05 §7's
 * raid progress) — RLS already lets any squad member read every squadmate's applications
 * (`applications_select`), so this is a plain read, no RPC needed.
 */
export async function getSquadWeeklyApplicationCount(squadId: string, today: Date = new Date()): Promise<number> {
  const { data: members, error: membersError } = await supabase
    .from('profiles')
    .select('id')
    .eq('squad_id', squadId)
    .eq('is_bot', false);

  if (membersError) {
    logSupabaseError('squadsRepo.getSquadWeeklyApplicationCount (members)', membersError);
    throw new Error('Could not check the squad raid. Check your connection and try again.');
  }

  const memberIds = (members as { id: string }[]).map((member) => member.id);
  if (memberIds.length === 0) return 0;

  const monday = toLocalDateString(mondayOf(today));
  const { count, error } = await supabase
    .from('applications')
    .select('id', { count: 'exact', head: true })
    .in('user_id', memberIds)
    .gte('applied_on', monday);

  if (error) {
    logSupabaseError('squadsRepo.getSquadWeeklyApplicationCount (applications)', error);
    throw new Error('Could not check the squad raid. Check your connection and try again.');
  }

  return count ?? 0;
}
