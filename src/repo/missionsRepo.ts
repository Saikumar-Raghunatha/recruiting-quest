// Every Supabase call for the `user_missions` table lives here (docs/07 §3).

import { BASE_MISSIONS, type EvidenceType, type LogKind } from '@/game/catalog';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';

export type MissionStatus = 'locked' | 'available' | 'pending_approval' | 'completed';
export type MissionSource = 'base' | 'recommended';

/** One row from `user_missions` (docs/02 §4.3), converted to camelCase. */
export type UserMission = {
  id: string;
  userId: string;
  templateKey: string;
  stage: number;
  title: string;
  description: string;
  aiTitle: string | null;
  aiTip: string | null;
  evidenceType: EvidenceType;
  logKind: LogKind | null;
  targetCount: number;
  difficulty: number;
  status: MissionStatus;
  source: MissionSource;
  reason: string | null;
  xpAwarded: number | null;
  completedAt: string | null;
  createdAt: string;
};

/** The raw shape Supabase returns: snake_case columns, exactly as in schema.sql. */
type UserMissionRow = {
  id: string;
  user_id: string;
  template_key: string;
  stage: number;
  title: string;
  description: string;
  ai_title: string | null;
  ai_tip: string | null;
  evidence_type: EvidenceType;
  log_kind: LogKind | null;
  target_count: number;
  difficulty: number;
  status: MissionStatus;
  source: MissionSource;
  reason: string | null;
  xp_awarded: number | null;
  completed_at: string | null;
  created_at: string;
};

function toUserMission(row: UserMissionRow): UserMission {
  return {
    id: row.id,
    userId: row.user_id,
    templateKey: row.template_key,
    stage: row.stage,
    title: row.title,
    description: row.description,
    aiTitle: row.ai_title,
    aiTip: row.ai_tip,
    evidenceType: row.evidence_type,
    logKind: row.log_kind,
    targetCount: row.target_count,
    difficulty: row.difficulty,
    status: row.status,
    source: row.source,
    reason: row.reason,
    xpAwarded: row.xp_awarded,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  };
}

/**
 * Creates the starting journey for a brand-new user: every base mission template
 * (src/game/catalog.ts), Stage 1 `available`, Stages 2–5 `locked` (docs/04 §2).
 * Called once, right after Onboarding creates the profile row. Safe to call again for the
 * same user (e.g. retrying "Start my quest" after a transient failure): it only inserts
 * when the user has no missions yet, instead of creating duplicates every retry.
 */
export async function createBaseMissions(userId: string): Promise<void> {
  const { count, error: countError } = await supabase
    .from('user_missions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);

  if (countError) {
    logSupabaseError('missionsRepo.createBaseMissions (count)', countError);
    throw new Error('Could not set up your missions. Check your connection and try again.');
  }

  if (count && count > 0) return;

  const rows = BASE_MISSIONS.map((template) => ({
    user_id: userId,
    template_key: template.key,
    stage: template.stage,
    title: template.title,
    description: template.description,
    evidence_type: template.evidenceType,
    log_kind: template.logKind ?? null,
    target_count: template.targetCount,
    difficulty: template.difficulty,
    status: (template.stage === 1 ? 'available' : 'locked') satisfies MissionStatus,
    source: 'base' satisfies MissionSource,
  }));

  const { error } = await supabase.from('user_missions').insert(rows);

  if (error) {
    logSupabaseError('missionsRepo.createBaseMissions (insert)', error);
    throw new Error('Could not set up your missions. Check your connection and try again.');
  }
}

/** Every mission on the signed-in user's journey map, stage first then oldest first. */
export async function listMyMissions(userId: string): Promise<UserMission[]> {
  const { data, error } = await supabase
    .from('user_missions')
    .select('*')
    .eq('user_id', userId)
    .order('stage', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) {
    logSupabaseError('missionsRepo.listMyMissions', error);
    throw new Error('Could not load your missions. Check your connection and try again.');
  }

  return (data as UserMissionRow[]).map(toUserMission);
}
