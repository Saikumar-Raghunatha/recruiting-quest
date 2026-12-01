// Every Supabase call for the `user_missions` table lives here (docs/07 §3).

import { BASE_MISSIONS, getMissionTemplate, type EvidenceType, type LogKind } from '@/game/catalog';
import type { Recommendation, ReasonUpdate, RuleId } from '@/game/engine';
import { logDuplicateKey } from '@/game/logDuplicates';
import { validateLink } from '@/game/links';
import { getLogProgress, type LogProgress, type LogProgressEntry } from '@/game/missionProgress';
import {
  isStageUnlocked, LOG_STAGE_UNLOCK_RULES, logStagesToUnlock, type LogUnlockStage, type StageUnlockCounts,
} from '@/game/stageUnlocks';
import { supabase } from '@/lib/supabase';
import {
  listMyApplications,
  listMyCoffeeChats,
  listMyInterviews,
} from '@/repo/logsRepo';
import { setCurrentStage } from '@/repo/profilesRepo';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError } from '@/utils/userFacingError';

export type MissionStatus = 'locked' | 'available' | 'pending_approval' | 'completed';
export type MissionSource = 'base' | 'recommended';

/** One row from `user_missions` (docs/02 §4.3), converted to camelCase. */
export type UserMission = {
  id: string;
  userId: string;
  squadId: string;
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
  /** Which rule (R1–R5) created this mission (docs/02 §4.3) — null for a base mission, or
   * a recommended one saved before this column existed (game/engine.ts backfills those). */
  ruleId: RuleId | null;
  xpAwarded: number | null;
  completedAt: string | null;
  createdAt: string;
};

/** The raw shape Supabase returns: snake_case columns, exactly as in schema.sql. */
type UserMissionRow = {
  id: string;
  user_id: string;
  squad_id: string;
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
  rule_id: RuleId | null;
  xp_awarded: number | null;
  completed_at: string | null;
  created_at: string;
};

function toUserMission(row: UserMissionRow): UserMission {
  return {
    id: row.id,
    userId: row.user_id,
    squadId: row.squad_id,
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
    ruleId: row.rule_id,
    xpAwarded: row.xp_awarded,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  };
}

export function baseMissionRows(userId: string, squadId: string) {
  return BASE_MISSIONS.map((template) => ({
    user_id: userId,
    squad_id: squadId,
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
}

/** Ensures every base mission exists for this membership, including partial legacy histories. */
export async function createBaseMissions(userId: string, squadId: string): Promise<void> {
  const { data, error: readError } = await supabase.from('user_missions')
    .select('template_key').eq('user_id', userId).eq('squad_id', squadId).eq('source', 'base');

  if (readError) {
    logSupabaseError('missionsRepo.createBaseMissions (read)', readError);
    throw new UserFacingError('Could not set up your missions. Check your connection and try again.');
  }

  const existing = new Set(data.map(({ template_key }) => template_key));
  const missing = baseMissionRows(userId, squadId).filter(({ template_key }) => !existing.has(template_key));
  if (!missing.length) return;
  const { error } = await supabase.from('user_missions').insert(missing);
  if (error) {
    logSupabaseError('missionsRepo.createBaseMissions (insert)', error);
    throw new UserFacingError('Could not set up your missions. Check your connection and try again.');
  }
}

/** Every mission on the signed-in user's journey map, stage first then oldest first. */
export async function listMyMissions(userId: string, squadId: string): Promise<UserMission[]> {
  const { data, error } = await supabase
    .from('user_missions')
    .select('*')
    .eq('user_id', userId).eq('squad_id', squadId)
    .order('stage', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) {
    logSupabaseError('missionsRepo.listMyMissions', error);
    throw new UserFacingError('Could not load your missions. Check your connection and try again.');
  }

  const missions = (data as UserMissionRow[]).map(toUserMission);
  const mockIndex = missions.findIndex((mission) => mission.templateKey === 'S4_MOCK_INTERVIEW');
  const realIndex = missions.findIndex((mission) => mission.templateKey === 'S4_REAL_INTERVIEW');
  if (mockIndex >= 0 && realIndex >= 0 && realIndex < mockIndex) {
    const [mock] = missions.splice(mockIndex, 1);
    missions.splice(realIndex, 0, mock);
  }
  return missions;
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
    throw new UserFacingError('Could not save your evidence. Check your connection and try again.');
  }

  const { data, error } = await supabase
    .from('user_missions')
    .update({ status: 'completed' satisfies MissionStatus, completed_at: new Date().toISOString() })
    .eq('id', mission.id).eq('squad_id', mission.squadId)
    .select('*')
    .single();

  if (error) {
    logSupabaseError('missionsRepo.completeLinkMission (status)', error);
    throw new UserFacingError('Could not mark this mission complete. Check your connection and try again.');
  }

  if (mission.source === 'base') {
    await unlockNextStageIfComplete(mission.userId, mission.squadId, mission.stage);
  }

  return toUserMission(data as UserMissionRow);
}

/**
 * Saves new recommended missions from the mission engine (game/engine.ts, docs/04 §4–§5)
 * as `user_missions` rows: `source: 'recommended'`, `status: 'available'`, `reason` filled
 * in, title/description/evidence shape copied from the catalog template. A no-op for an
 * empty list, so callers don't need to check first.
 */
export async function createRecommendedMissions(
  userId: string,
  squadId: string,
  recommendations: Recommendation[],
): Promise<UserMission[]> {
  if (recommendations.length === 0) return [];

  const rows = recommendations.map((recommendation) => {
    const template = getMissionTemplate(recommendation.templateKey);
    if (!template) throw new Error(`Unknown mission template: ${recommendation.templateKey}`);
    return {
      user_id: userId,
      squad_id: squadId,
      template_key: template.key,
      stage: template.stage,
      title: template.title,
      description: template.description,
      evidence_type: template.evidenceType,
      log_kind: template.logKind ?? null,
      target_count: template.targetCount,
      difficulty: template.difficulty,
      status: 'available' satisfies MissionStatus,
      source: 'recommended' satisfies MissionSource,
      reason: recommendation.reason,
      rule_id: recommendation.ruleId,
    };
  });

  const { data, error } = await supabase.from('user_missions').insert(rows).select('*');

  if (error) {
    logSupabaseError('missionsRepo.createRecommendedMissions', error);
    throw new UserFacingError('Could not save your recommendations. Check your connection and try again.');
  }

  return (data as UserMissionRow[]).map(toUserMission);
}

/**
 * Applies the changes `game/engine.ts`'s `refreshReasons()` computed (docs/04 §4 guard
 * rail 4): keeps a still-firing recommendation's reason current, freezes a no-longer-firing
 * one, and/or backfills a missing `rule_id` from its template key — each update only
 * touches the column(s) it actually set. A plain loop of single-row updates — simple, and
 * small enough at this app's scale (at most 3 uncompleted recommended missions per user)
 * not to matter. A no-op for an empty list.
 */
export async function updateMissionReasons(squadId: string, updates: ReasonUpdate[]): Promise<void> {
  for (const update of updates) {
    const patch: { reason?: string; rule_id?: RuleId } = {};
    if (update.reason !== undefined) patch.reason = update.reason;
    if (update.ruleId !== undefined) patch.rule_id = update.ruleId;
    if (Object.keys(patch).length === 0) continue;

    const { error } = await supabase.from('user_missions').update(patch).eq('id', update.missionId).eq('squad_id', squadId);

    if (error) {
      logSupabaseError('missionsRepo.updateMissionReasons', error);
      throw new UserFacingError('Could not refresh your recommendations. Check your connection and try again.');
    }
  }
}

/** Saves validated copy without changing the mission or replacing previously saved AI copy. */
export async function saveMissionAiCopy(userId: string, squadId: string, entries: { id: string; title: string; tip: string }[]): Promise<void> {
  for (const { id, title, tip } of entries) {
    const { error } = await supabase.from('user_missions')
      .update({ ai_title: title, ai_tip: tip })
      .eq('user_id', userId).eq('squad_id', squadId)
      .eq('id', id)
      .is('ai_title', null)
      .is('ai_tip', null);

    if (error) {
      logSupabaseError('missionsRepo.saveMissionAiCopy', error);
      throw new UserFacingError('Could not save personalized mission copy.');
    }
  }
}

/** Any mission visible via RLS (yours or a squadmate's) — the approval flow needs to look
 * up the *requester's* mission on the reviewer's phone, which isn't in that phone's own
 * `listMyMissions` result (docs/08 Step 7). */
export async function getMissionById(id: string, squadId: string): Promise<UserMission | null> {
  const { data, error } = await supabase.from('user_missions').select('*').eq('id', id).eq('squad_id', squadId).maybeSingle();

  if (error) {
    logSupabaseError('missionsRepo.getMissionById', error);
    throw new UserFacingError('Could not load that mission. Check your connection and try again.');
  }

  return data ? toUserMission(data as UserMissionRow) : null;
}

// Reads the latest saved evidence from Upload your résumé.
export async function getSavedResumeUrl(userId: string, squadId: string): Promise<string | null> {
  const { data, error } = await supabase.from('evidence')
    .select('url,user_missions!inner(template_key)')
    .eq('user_id', userId)
    .eq('type', 'link')
    .eq('user_missions.user_id', userId)
    .eq('user_missions.squad_id', squadId)
    .eq('user_missions.template_key', 'S1_UPLOAD_RESUME')
    .not('url', 'is', null)
    .order('created_at', { ascending: false })
    .order('id')
    .limit(1)
    .maybeSingle();

  if (error) {
    logSupabaseError('missionsRepo.getSavedResumeUrl', error);
    throw new UserFacingError('Could not load the saved résumé link. Try again.');
  }

  const url = typeof data?.url === 'string' ? data.url.trim() : null;
  return url && validateLink('S1_UPLOAD_RESUME', url).ok ? url : null;
}

/**
 * Completes an `approval` mission once the reviewer approves it (docs/03 #11, docs/08
 * Step 7): saves the attachment link + reviewer's comment as evidence, marks the mission
 * completed, and — for a base mission — checks the stage-unlock rule, same as
 * completeLinkMission. Does not award XP itself; GameContext.processEvent does, right
 * after this resolves, on the requester's own phone.
 */
export async function completeApprovalMission(
  mission: UserMission,
  evidence: { url: string | null; note: string | null },
): Promise<UserMission | null> {
  const current = await getMissionById(mission.id, mission.squadId);
  if (current?.status === 'completed') {
    if (current.source === 'base') await unlockNextStageIfComplete(current.userId, current.squadId, current.stage);
    return current;
  }
  if (current?.status !== 'pending_approval') return null;

  // Save evidence before completion. Replays use the same evidence ID, so two
  // handlers can safely arrive here before either one transitions the mission.
  const { error: evidenceError } = await supabase.from('evidence').upsert({
    id: mission.id,
    user_mission_id: mission.id,
    user_id: mission.userId,
    type: 'approval',
    url: evidence.url,
    note: evidence.note,
  }, { onConflict: 'id', ignoreDuplicates: true });

  if (evidenceError) {
    logSupabaseError('missionsRepo.completeApprovalMission (evidence)', evidenceError);
    throw new UserFacingError('Could not save your evidence. Check your connection and try again.');
  }

  const { data, error } = await supabase
    .from('user_missions')
    .update({ status: 'completed' satisfies MissionStatus, completed_at: new Date().toISOString() })
    .eq('id', mission.id).eq('squad_id', mission.squadId)
    .eq('status', 'pending_approval')
    .select('*')
    .maybeSingle();

  if (error) {
    logSupabaseError('missionsRepo.completeApprovalMission (status)', error);
    throw new UserFacingError('Could not mark this mission complete. Check your connection and try again.');
  }

  if (!data) return null;

  if (mission.source === 'base') {
    await unlockNextStageIfComplete(mission.userId, mission.squadId, mission.stage);
  }

  return toUserMission(data as UserMissionRow);
}

/**
 * Foundation and Interview still unlock their next stage through base mission completion.
 * Apply and Interview use the separate log gates in reconcileLogStageUnlocks.
 */
async function unlockNextStageIfComplete(userId: string, squadId: string, stage: number): Promise<void> {
  if (stage !== 1 && stage !== 4) return;

  const { data, error } = await supabase
    .from('user_missions')
    .select('status')
    .eq('user_id', userId).eq('squad_id', squadId)
    .eq('stage', stage)
    .eq('source', 'base');

  if (error) {
    logSupabaseError('missionsRepo.unlockNextStageIfComplete (check)', error);
    throw new UserFacingError('Could not check your stage progress. Check your connection and try again.');
  }

  const stageComplete = data.length > 0 && (data as { status: MissionStatus }[]).every((row) => row.status === 'completed');
  if (!stageComplete) return;

  const { error: unlockError } = await supabase
    .from('user_missions')
    .update({ status: 'available' satisfies MissionStatus })
    .eq('user_id', userId).eq('squad_id', squadId)
    .eq('stage', stage + 1)
    .eq('source', 'base')
    .eq('status', 'locked');

  if (unlockError) {
    logSupabaseError('missionsRepo.unlockNextStageIfComplete (unlock)', unlockError);
    throw new UserFacingError('Could not unlock your next stage. Check your connection and try again.');
  }

  await setCurrentStage(userId, squadId, stage + 1);
}

/**
 * Reads the saved entries and permanently opens any newly eligible log-gated stages.
 * Only the request that changes locked rows reports a new unlock.
 */
export async function reconcileLogStageUnlocks(userId: string, squadId: string, currentMissions: UserMission[]): Promise<{
  missions: UserMission[];
  counts: StageUnlockCounts | null;
  unlocked: LogUnlockStage[];
  profileAdvanced: boolean;
}> {
  let missions = currentMissions;
  let counts: StageUnlockCounts | null = null;
  let unlocked: LogUnlockStage[] = [];
  if (missions.some((mission) => mission.source === 'base' && mission.status === 'locked'
    && mission.templateKey !== 'S4_REAL_INTERVIEW' && LOG_STAGE_UNLOCK_RULES.some(({ stage }) => stage === mission.stage))) {
    const [chats, applications] = await Promise.all([listMyCoffeeChats(userId, squadId), listMyApplications(userId, squadId)]);
    counts = {
      coffeeChats: new Set(chats.map(logDuplicateKey)).size,
      applications: new Set(applications.map(logDuplicateKey)).size,
    };
    const eligible = logStagesToUnlock(missions, counts);
    if (eligible.length > 0) {
      const { data, error } = await supabase.from('user_missions')
        .update({ status: 'available' satisfies MissionStatus })
        .eq('user_id', userId).eq('squad_id', squadId)
        .eq('source', 'base')
        .eq('status', 'locked')
        .neq('template_key', 'S4_REAL_INTERVIEW')
        .in('stage', eligible)
        .select('id, stage');
      if (error) {
        logSupabaseError('missionsRepo.reconcileLogStageUnlocks', error);
        throw new UserFacingError('Could not unlock your next stage. Check your connection and try again.');
      }
      unlocked = eligible.filter((stage) => data.some((row) => row.stage === stage));
      const updated = new Set(data.map(({ id }) => id));
      missions = await listMyMissions(userId, squadId).catch(() => currentMissions.map((mission) =>
        updated.has(mission.id) ? { ...mission, status: 'available' as const } : mission));
    }
  }
  if (missions.some((mission) => mission.templateKey === 'S4_MOCK_INTERVIEW' && mission.status === 'completed')
    && missions.some((mission) => mission.templateKey === 'S4_REAL_INTERVIEW' && mission.status === 'locked')) {
    const { data, error } = await supabase.from('user_missions')
      .update({ status: 'available' satisfies MissionStatus })
      .eq('user_id', userId).eq('squad_id', squadId)
      .eq('template_key', 'S4_REAL_INTERVIEW').eq('status', 'locked')
      .select('*').maybeSingle();
    if (error) {
      logSupabaseError('missionsRepo.reconcileLogStageUnlocks (interview)', error);
      throw new UserFacingError('Could not unlock your real interview mission. Try again.');
    }
    missions = data ? missions.map((mission) => mission.id === data.id ? toUserMission(data as UserMissionRow) : mission)
      : await listMyMissions(userId, squadId);
  }
  const latest = LOG_STAGE_UNLOCK_RULES.reduce(
    (highest, { stage }) => isStageUnlocked(stage, missions) ? Math.max(highest, stage) : highest,
    0,
  );
  // Repair the profile if an earlier request opened the missions before its profile write finished.
  const profileAdvanced = latest > 0 && await setCurrentStage(userId, squadId, latest).catch(() => false);
  return { missions, counts, unlocked, profileAdvanced };
}

/**
 * Completes an open REC_GET_REFERRALS mission once the receiver has 2 qualifying referrals
 * (checked by the caller via src/game/leads.ts's `referralMissionReached` — Shared job
 * leads). This is the same plain "flip to completed" update `completeLinkMission` does; the
 * database trigger `capture_squad_mission_credit()` re-validates the referral count
 * authoritatively and pays the mission's XP, exactly like every other mission. A no-op
 * (returns null) if the mission is already completed, matching the idempotent "no double
 * XP" requirement.
 */
export async function completeReferralMission(mission: UserMission): Promise<UserMission | null> {
  const { data, error } = await supabase
    .from('user_missions')
    .update({ status: 'completed' satisfies MissionStatus, completed_at: new Date().toISOString() })
    .eq('id', mission.id)
    .neq('status', 'completed')
    .select('*')
    .maybeSingle();

  if (error) {
    logSupabaseError('missionsRepo.completeReferralMission', error);
    throw new UserFacingError('Could not complete this mission. Check your connection and try again.');
  }

  return data ? toUserMission(data as UserMissionRow) : null;
}

/**
 * Dev tools "Unlock all stages" (docs/08 Step 4, Me tab): flips every locked base mission
 * straight to available and sets `current_stage` to 5, so later stages are reachable for
 * testing without playing through Stage 1–4 first. Only shown when EXPO_PUBLIC_DEV_TOOLS
 * is true (AGENTS.md §7).
 */
export async function devUnlockAllStages(userId: string, squadId: string): Promise<void> {
  const { error } = await supabase
    .from('user_missions')
    .update({ status: 'available' satisfies MissionStatus })
    .eq('user_id', userId).eq('squad_id', squadId)
    .eq('source', 'base')
    .eq('status', 'locked')
    .neq('template_key', 'S4_REAL_INTERVIEW');

  if (error) {
    logSupabaseError('missionsRepo.devUnlockAllStages (missions)', error);
    throw new UserFacingError('Could not unlock stages. Check your connection and try again.');
  }

  await setCurrentStage(userId, squadId, 5);
}

/**
 * The entries that can count toward the mission's progress. An offer is an application
 * whose status is `offer`. The game layer applies the mission's counting rules.
 */
async function entriesForMission(mission: UserMission): Promise<LogProgressEntry[]> {
  switch (mission.logKind) {
    case 'application':
      return (await listMyApplications(mission.userId, mission.squadId)).map((row) => ({ ...row, duplicateKey: logDuplicateKey(row) }));
    case 'coffee_chat':
      return (await listMyCoffeeChats(mission.userId, mission.squadId)).map((row) => ({ ...row, duplicateKey: logDuplicateKey(row) }));
    case 'interview':
      return listMyInterviews(mission.userId, mission.squadId);
    case 'offer':
      return (await listMyApplications(mission.userId, mission.squadId))
        .filter((row) => row.status === 'offer').map((row) => ({ ...row, duplicateKey: logDuplicateKey(row) }));
    case null:
    case undefined:
      return [];
  }
}

/**
 * How many qualifying entries a log_count mission has right now (docs/03 #11's "7 / 10").
 * Read-only — use `recomputeLogCountMissions` to also auto-complete it once it's reached.
 */
export async function getLogCountProgress(mission: UserMission): Promise<LogProgress> {
  return getLogProgress(mission, await entriesForMission(mission));
}

/**
 * Re-checks every `log_count` mission the user has **available** and completes any that
 * reached their target: saves an evidence row ("Count reached N"), marks it `completed`,
 * and — for a base mission — checks whether its stage just unlocked the next one. Called
 * after any log entry changes (docs/04 §5), or for one mission when its detail opens.
 * Returns the missions that
 * were just completed (now carrying their final `status`/`completedAt`), so the caller
 * (GameContext's `processEvent`, Step 6) knows to award their XP. Does not award XP itself.
 */
export async function recomputeLogCountMissions(userId: string, squadId: string, missionId?: string): Promise<UserMission[]> {
  const availableMissions = supabase
    .from('user_missions')
    .select('*')
    .eq('user_id', userId).eq('squad_id', squadId)
    .eq('evidence_type', 'log_count')
    .eq('status', 'available');
  if (missionId) availableMissions.eq('id', missionId);
  const { data: logCountRows, error: fetchError } = await availableMissions;

  if (fetchError) {
    logSupabaseError('missionsRepo.recomputeLogCountMissions (fetch)', fetchError);
    throw new UserFacingError('Could not check your mission progress. Check your connection and try again.');
  }

  const missions = (logCountRows as UserMissionRow[]).map(toUserMission);
  const completedMissions: UserMission[] = [];

  for (const mission of missions) {
    const progress = await getLogCountProgress(mission);
    if (!progress.reachedTarget) continue;

    const { error: evidenceError } = await supabase.from('evidence').insert({
      user_mission_id: mission.id,
      user_id: userId,
      type: 'log_count',
      note: progress.tailored === null
        ? `Count reached ${mission.targetCount}`
        : `Logged ${progress.count} applications with ${progress.tailored} tailoring notes`,
    });

    if (evidenceError) {
      logSupabaseError('missionsRepo.recomputeLogCountMissions (evidence)', evidenceError);
      throw new UserFacingError('Could not save your progress. Check your connection and try again.');
    }

    const completedAt = new Date().toISOString();
    const { error: completeError } = await supabase
      .from('user_missions')
      .update({ status: 'completed' satisfies MissionStatus, completed_at: completedAt })
      .eq('id', mission.id).eq('squad_id', mission.squadId);

    if (completeError) {
      logSupabaseError('missionsRepo.recomputeLogCountMissions (complete)', completeError);
      throw new UserFacingError('Could not mark this mission complete. Check your connection and try again.');
    }

    completedMissions.push({ ...mission, status: 'completed', completedAt });

    if (mission.source === 'base') {
      await unlockNextStageIfComplete(userId, squadId, mission.stage);
    }
  }

  return completedMissions;
}
