// Every Supabase call for the `user_missions` table lives here (docs/07 §3).

import { BASE_MISSIONS, type EvidenceType, type LogKind } from '@/game/catalog';
import { supabase } from '@/lib/supabase';
import { setCurrentStage } from '@/repo/profilesRepo';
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

/** One mission by id, for Mission detail (docs/03 #11). Null if it doesn't exist. */
export async function getMission(id: string): Promise<UserMission | null> {
  const { data, error } = await supabase.from('user_missions').select('*').eq('id', id).maybeSingle();

  if (error) {
    logSupabaseError('missionsRepo.getMission', error);
    throw new Error('Could not load this mission. Check your connection and try again.');
  }

  return data ? toUserMission(data as UserMissionRow) : null;
}

/**
 * Submits a validated link as evidence and marks the mission completed (Mission detail,
 * docs/03 #11 "link" evidence). The caller validates the link with game/links.ts first —
 * this just saves it. If this was a base mission, also checks whether its whole stage is
 * now done and unlocks the next one (docs/04 §2). Does **not** award XP yet (Step 6).
 */
export async function completeLinkMission(mission: UserMission, url: string): Promise<UserMission> {
  const { error: evidenceError } = await supabase.from('evidence').insert({
    user_mission_id: mission.id,
    user_id: mission.userId,
    type: 'link',
    url,
  });

  if (evidenceError) {
    logSupabaseError('missionsRepo.completeLinkMission (evidence)', evidenceError);
    throw new Error('Could not save your evidence. Check your connection and try again.');
  }

  const { data, error } = await supabase
    .from('user_missions')
    .update({ status: 'completed' satisfies MissionStatus, completed_at: new Date().toISOString() })
    .eq('id', mission.id)
    .select('*')
    .single();

  if (error) {
    logSupabaseError('missionsRepo.completeLinkMission (status)', error);
    throw new Error('Could not mark this mission complete. Check your connection and try again.');
  }

  if (mission.source === 'base') {
    await unlockNextStageIfComplete(mission.userId, mission.stage);
  }

  return toUserMission(data as UserMissionRow);
}

/**
 * Stage unlock rule (docs/04 §2): once every *base* mission in `stage` is completed,
 * flips Stage `stage + 1`'s locked base missions to available and bumps
 * `profiles.current_stage`. Recommended missions never block this. No-op past Stage 5.
 */
async function unlockNextStageIfComplete(userId: string, stage: number): Promise<void> {
  if (stage >= 5) return;

  const { data, error } = await supabase
    .from('user_missions')
    .select('status')
    .eq('user_id', userId)
    .eq('stage', stage)
    .eq('source', 'base');

  if (error) {
    logSupabaseError('missionsRepo.unlockNextStageIfComplete (check)', error);
    throw new Error('Could not check your stage progress. Check your connection and try again.');
  }

  const stageComplete = (data as { status: MissionStatus }[]).every((row) => row.status === 'completed');
  if (!stageComplete) return;

  const { error: unlockError } = await supabase
    .from('user_missions')
    .update({ status: 'available' satisfies MissionStatus })
    .eq('user_id', userId)
    .eq('stage', stage + 1)
    .eq('source', 'base')
    .eq('status', 'locked');

  if (unlockError) {
    logSupabaseError('missionsRepo.unlockNextStageIfComplete (unlock)', unlockError);
    throw new Error('Could not unlock your next stage. Check your connection and try again.');
  }

  await setCurrentStage(userId, stage + 1);
}

/**
 * Dev tools "Unlock all stages" (docs/08 Step 4, Me tab): flips every locked base mission
 * straight to available and sets `current_stage` to 5, so later stages are reachable for
 * testing without playing through Stage 1–4 first. Only shown when EXPO_PUBLIC_DEV_TOOLS
 * is true (AGENTS.md §7).
 */
export async function devUnlockAllStages(userId: string): Promise<void> {
  const { error } = await supabase
    .from('user_missions')
    .update({ status: 'available' satisfies MissionStatus })
    .eq('user_id', userId)
    .eq('source', 'base')
    .eq('status', 'locked');

  if (error) {
    logSupabaseError('missionsRepo.devUnlockAllStages (missions)', error);
    throw new Error('Could not unlock stages. Check your connection and try again.');
  }

  await setCurrentStage(userId, 5);
}
