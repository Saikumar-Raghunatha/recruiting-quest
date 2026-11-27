// Reads from `activity_feed` live here (docs/07 §3) — the squad's live feed (docs/03 #8).
// Writes stay in xpRepo.postActivityFeedItem, shared by every repo that posts a feed item
// (see docs/08 Step 6's Decisions for why); approvalsRepo reuses that same writer.

import { supabase } from '@/lib/supabase';
import type { ActivityFeedType } from '@/repo/xpRepo';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError } from '@/utils/userFacingError';

/** One row from `activity_feed` (docs/02 §4.11), converted to camelCase. */
export type ActivityFeedItem = {
  id: string;
  squadId: string;
  actorId: string;
  type: ActivityFeedType;
  message: string;
  createdAt: string;
};

type ActivityFeedRow = {
  id: string;
  squad_id: string;
  actor_id: string;
  type: ActivityFeedType;
  message: string;
  created_at: string;
};

function toActivityFeedItem(row: ActivityFeedRow): ActivityFeedItem {
  return {
    id: row.id,
    squadId: row.squad_id,
    actorId: row.actor_id,
    type: row.type,
    message: row.message,
    createdAt: row.created_at,
  };
}

/** Capped at a reasonable page size — the Squad tab shows a live feed, not full history. */
const FEED_LIMIT = 50;

/** The squad's live feed, newest first (docs/03 #8). */
export async function listActivityFeed(squadId: string): Promise<ActivityFeedItem[]> {
  const { data, error } = await supabase
    .from('activity_feed')
    .select('*')
    .eq('squad_id', squadId)
    .order('created_at', { ascending: false })
    .limit(FEED_LIMIT);

  if (error) {
    logSupabaseError('feedRepo.listActivityFeed', error);
    throw new UserFacingError('Could not load the activity feed. Check your connection and try again.');
  }

  return (data as ActivityFeedRow[]).map(toActivityFeedItem);
}
