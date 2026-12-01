// Pure rules for Nudge & Cheer (docs/03 Squad tab, docs/05 "no XP for sending or receiving"):
// no React, Supabase, or AI — the server (send_encouragement RPC) re-checks the same limits.

import { daysAgo } from '@/utils/dates';

export type EncouragementKind = 'cheer' | 'nudge';

/** Tappable preset messages for Cheer — nudges never carry a message. */
export const CHEER_PRESETS = ['Great work!', 'Keep going!', 'Proud of you!'] as const;

export const MAX_CHEERS_PER_DAY = 3;
export const MAX_NUDGES_PER_DAY = 1;
/** A nudge needs the receiver to have no xp_events for at least this many local days. */
export const NUDGE_INACTIVE_DAYS = 2;

/** Why the Cheer button to this receiver is blocked right now, or null when it's allowed. */
export function cheerDisabledReason(sentToReceiverToday: number): string | null {
  return sentToReceiverToday >= MAX_CHEERS_PER_DAY ? 'Already sent 3 cheers today' : null;
}

/** Why the Nudge button to this receiver is blocked right now, or null when it's allowed. */
export function nudgeDisabledReason(params: {
  /** The receiver's most recent xp_events local day ("YYYY-MM-DD"), or null if they never earned XP. */
  receiverLastActiveDate: string | null;
  alreadyNudgedToday: boolean;
  today?: Date;
}): string | null {
  const { receiverLastActiveDate, alreadyNudgedToday, today = new Date() } = params;
  if (receiverLastActiveDate !== null && daysAgo(receiverLastActiveDate, today) < NUDGE_INACTIVE_DAYS) {
    return 'Active today';
  }
  if (alreadyNudgedToday) return 'Already nudged today';
  return null;
}
