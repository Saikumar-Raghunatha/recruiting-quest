// Every Supabase call for `user_badges` lives here (docs/07 §3).

import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError } from '@/utils/userFacingError';

const DUPLICATE_KEY = '23505';

/** Every badge key this user has already earned (docs/05 §5's `alreadyEarned`). */
export async function listMyBadgeKeys(userId: string, squadId: string): Promise<string[]> {
  const { data, error } = await supabase.from('user_badges').select('badge_key').eq('user_id', userId).eq('squad_id', squadId);

  if (error) {
    logSupabaseError('badgesRepo.listMyBadgeKeys', error);
    throw new UserFacingError('Could not load your badges. Check your connection and try again.');
  }

  return (data as { badge_key: string }[]).map((row) => row.badge_key);
}

/**
 * Records that `userId` earned `badgeKey`. The primary key is (user_id, squad_id, badge_key), so a
 * retry hitting the same badge twice is a harmless unique-violation, not a real failure —
 * `newBadges()` shouldn't return an already-earned key anyway, but this stays safe either way.
 */
export async function awardBadge(userId: string, squadId: string, badgeKey: string): Promise<void> {
  const { error } = await supabase.from('user_badges').insert({ user_id: userId, squad_id: squadId, badge_key: badgeKey });

  if (error) {
    if (error.code === DUPLICATE_KEY) return;
    logSupabaseError('badgesRepo.awardBadge', error);
    throw new UserFacingError('Could not save your badge. Check your connection and try again.');
  }
}
