// Every Supabase call for `squad_encouragements` (Nudge & Cheer, docs/02 §4.13) lives here
// (docs/07 §3). Screens never import this directly — they go through useEncouragements().

import { supabase } from '@/lib/supabase';
import { toLocalDateString } from '@/utils/dates';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError } from '@/utils/userFacingError';

export type EncouragementKind = 'cheer' | 'nudge';

/** One row from `squad_encouragements` (docs/02 §4.13), converted to camelCase. */
export type Encouragement = {
  id: string;
  squadId: string;
  senderId: string;
  receiverId: string;
  kind: EncouragementKind;
  message: string | null;
  createdAt: string;
  readAt: string | null;
};

type EncouragementRow = {
  id: string;
  squad_id: string;
  sender_id: string;
  receiver_id: string;
  kind: EncouragementKind;
  message: string | null;
  created_at: string;
  read_at: string | null;
};

function toEncouragement(row: EncouragementRow): Encouragement {
  return {
    id: row.id,
    squadId: row.squad_id,
    senderId: row.sender_id,
    receiverId: row.receiver_id,
    kind: row.kind,
    message: row.message,
    createdAt: row.created_at,
    readAt: row.read_at,
  };
}

/** There's no other way for Postgres to know the phone's local day (same as xpRepo's streak calls). */
function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** send_encouragement()'s named exceptions (supabase/migrations/20261130_squad_encouragements.sql). */
const SEND_ERRORS: Record<string, string> = {
  CANNOT_TARGET_SELF: "You can't cheer or nudge yourself.",
  CANNOT_TARGET_BOT: "Bots don't need a cheer or a nudge.",
  RECEIVER_NOT_IN_SQUAD: 'That squadmate is no longer in this squad.',
  NOT_IN_SQUAD: "You're not in this squad anymore.",
  CHEER_LIMIT_REACHED: "You've already sent 3 cheers to them today.",
  NUDGE_LIMIT_REACHED: "You've already nudged them today.",
  RECEIVER_ACTIVE: 'They were active recently — no nudge needed.',
};

/** Sends one cheer or nudge; every rule is re-checked server-side by send_encouragement(). */
export async function sendEncouragement(
  squadId: string, receiverId: string, kind: EncouragementKind, message: string | null,
): Promise<Encouragement> {
  const { data, error } = await supabase.rpc('send_encouragement', {
    squad: squadId, receiver: receiverId, encouragement_kind: kind,
    message, local_zone: localTimeZone(),
  });

  if (error) {
    if (error.message in SEND_ERRORS) throw new UserFacingError(SEND_ERRORS[error.message]);
    logSupabaseError('encouragementsRepo.sendEncouragement', error);
    throw new UserFacingError('Could not send that. Check your connection and try again.');
  }

  return toEncouragement(data as EncouragementRow);
}

const RECEIVED_LIMIT = 50;

/** The signed-in user's received cheers and nudges, newest first — the Encouragements list. */
export async function listMyEncouragements(userId: string): Promise<Encouragement[]> {
  const { data, error } = await supabase
    .from('squad_encouragements')
    .select('*')
    .eq('receiver_id', userId)
    .order('created_at', { ascending: false })
    .limit(RECEIVED_LIMIT);

  if (error) {
    logSupabaseError('encouragementsRepo.listMyEncouragements', error);
    throw new UserFacingError('Could not load your encouragements. Check your connection and try again.');
  }

  return (data as EncouragementRow[]).map(toEncouragement);
}

/** Marks every one of these received rows read — called when the Encouragements list opens. */
export async function markEncouragementsRead(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await supabase
    .from('squad_encouragements')
    .update({ read_at: new Date().toISOString() })
    .in('id', ids);

  if (error) {
    logSupabaseError('encouragementsRepo.markEncouragementsRead', error);
    throw new UserFacingError('Could not mark those as read. Try again.');
  }
}

/**
 * What the signed-in user has already sent today to each of `receiverIds` — drives the
 * Cheer/Nudge disabled-reason text (src/game/encouragements.ts) without waiting on a failed
 * send. send_encouragement() still re-checks this on the server; this is only for the UI.
 */
export async function listSentToday(
  userId: string, receiverIds: string[],
): Promise<{ receiverId: string; kind: EncouragementKind }[]> {
  if (receiverIds.length === 0) return [];
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const { data, error } = await supabase
    .from('squad_encouragements')
    .select('receiver_id, kind')
    .eq('sender_id', userId)
    .in('receiver_id', receiverIds)
    .gte('created_at', startOfToday.toISOString());

  if (error) {
    logSupabaseError('encouragementsRepo.listSentToday', error);
    throw new UserFacingError('Could not check today’s cheers and nudges. Try again.');
  }

  return (data as { receiver_id: string; kind: EncouragementKind }[])
    .map(({ receiver_id, kind }) => ({ receiverId: receiver_id, kind }));
}

/**
 * Each member's most recent xp_events local day ("YYYY-MM-DD"), or null if they have none —
 * the Nudge rule (src/game/encouragements.ts: 2+ local days with no xp_events). One small
 * query per member rather than one big one, so an active member's long XP history never
 * needs to be read just to find their latest row.
 */
export async function listLastActiveLocalDates(userIds: string[]): Promise<Record<string, string | null>> {
  const entries = await Promise.all(userIds.map(async (id) => {
    const { data, error } = await supabase
      .from('xp_events')
      .select('created_at')
      .eq('user_id', id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      logSupabaseError('encouragementsRepo.listLastActiveLocalDates', error);
      throw new UserFacingError('Could not check squad activity. Try again.');
    }
    return [id, data ? toLocalDateString(new Date(data.created_at)) : null] as const;
  }));

  return Object.fromEntries(entries);
}
