// Every Supabase call for the `squads` table (plus the activity feed posts that go with
// creating/joining one) lives here (docs/07 §3).

import { getMyProfile } from '@/repo/profilesRepo';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';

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

// 6 uppercase characters, no 0/O or 1/I (docs/03 #5) — easy to read aloud between two phones.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
// invite_code is UNIQUE in the database; this many tries makes a collision practically
// impossible (33^6 ≈ 1.3 billion codes) while still failing safely instead of looping forever.
const MAX_CODE_ATTEMPTS = 5;
const POSTGRES_UNIQUE_VIOLATION = '23505';

function randomInviteCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * Posts "<name> started/joined the squad 🎉" to the feed. Best-effort: a failure here
 * shouldn't undo an already-successful create/join, so it's logged, not thrown.
 */
async function postJoinedSquadActivity(squadId: string, actorId: string, verb: 'started' | 'joined'): Promise<void> {
  const profile = await getMyProfile(actorId).catch(() => null);
  const name = profile?.displayName?.trim() || 'A new squadmate';

  const { error } = await supabase.from('activity_feed').insert({
    squad_id: squadId,
    actor_id: actorId,
    type: 'joined_squad',
    message: `${name} ${verb} the squad 🎉`,
  });

  if (error) {
    logSupabaseError('squadsRepo.postJoinedSquadActivity', error);
    console.warn('Could not post to the activity feed:', error.message);
  }
}

/**
 * Creates a new squad with a fresh invite code, makes the creator its first member, and
 * posts the "started the squad" feed item. docs/03 #5: "Create a squad".
 */
export async function createSquad(name: string, creatorId: string): Promise<Squad> {
  let lastError: { message: string; code?: string } | null = null;

  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
    const { data, error } = await supabase
      .from('squads')
      .insert({ name, invite_code: randomInviteCode(), created_by: creatorId })
      .select('*')
      .single();

    if (!error) {
      const squad = toSquad(data as SquadRow);

      const { error: profileError } = await supabase
        .from('profiles')
        .update({ squad_id: squad.id })
        .eq('id', creatorId);

      if (profileError) {
        logSupabaseError('squadsRepo.createSquad (profile update)', profileError);
        throw new Error('Could not join your new squad. Check your connection and try again.');
      }

      await postJoinedSquadActivity(squad.id, creatorId, 'started');
      return squad;
    }

    lastError = error;
    // Anything other than "that invite code is already taken" won't be fixed by retrying.
    if (error.code !== POSTGRES_UNIQUE_VIOLATION) break;
  }

  logSupabaseError('squadsRepo.createSquad (insert)', lastError);
  throw new Error('Could not create your squad. Check your connection and try again.');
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
  await postJoinedSquadActivity(squad.id, userId, 'joined');
  return squad;
}
