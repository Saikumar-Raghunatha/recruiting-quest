// Defines the saved-log stage gates, their prerequisite order, and Journey copy.
import { getStage } from './catalog';

export type StageUnlockCounts = { coffeeChats: number; applications: number };
type StageMission = { stage: number; status: string; source: string };

export const LOG_STAGE_UNLOCK_RULES = [
  { stage: 3, previousStage: 2, count: 'coffeeChats', target: 2, singular: 'coffee chat', plural: 'coffee chats' },
  { stage: 4, previousStage: 3, count: 'applications', target: 1, singular: 'application', plural: 'applications' },
] as const;

export type LogUnlockStage = (typeof LOG_STAGE_UNLOCK_RULES)[number]['stage'];
type LogStageRule = (typeof LOG_STAGE_UNLOCK_RULES)[number];

export function isStageUnlocked(stage: number, missions: readonly StageMission[]): boolean {
  const base = missions.filter((mission) => mission.stage === stage && mission.source === 'base');
  return base.length > 0 && base.every((mission) => mission.status !== 'locked');
}

export function logStagesToUnlock(missions: readonly StageMission[], counts: StageUnlockCounts): LogUnlockStage[] {
  const unlocked: LogUnlockStage[] = [];
  for (const rule of LOG_STAGE_UNLOCK_RULES) {
    if (!isStageUnlocked(rule.previousStage, missions) && !unlocked.some((stage) => stage === rule.previousStage)) continue;
    if (counts[rule.count] >= rule.target && missions.some(
      (mission) => mission.source === 'base' && mission.stage === rule.stage && mission.status === 'locked',
    )) {
      unlocked.push(rule.stage);
    }
  }
  return unlocked;
}

function stageName(stage: number): string {
  return `Stage ${stage} · ${getStage(stage)!.name}`;
}

function logRequirement(rule: LogStageRule): string {
  const { target, singular, plural } = rule;
  return `Log ${target} ${target === 1 ? singular : plural}`;
}

export function stageUnlockRequirement(
  stage: number, missions: readonly StageMission[], counts: StageUnlockCounts | null,
): string {
  const rule = LOG_STAGE_UNLOCK_RULES.find((entry) => entry.stage === stage);
  if (!rule) {
    return stage === 2 || stage === 5
      ? `Complete all ${stageName(stage - 1)} missions to unlock.`
      : 'Complete the previous stage to unlock these missions.';
  }
  const progress = counts ? ` (${Math.min(counts[rule.count], rule.target)} of ${rule.target})` : '';
  const requirement = `${logRequirement(rule)} to unlock${progress}`;
  return isStageUnlocked(rule.previousStage, missions)
    ? requirement
    : `${requirement}. Unlock ${stageName(rule.previousStage)} first.`;
}

export function logMissionUnlockCopy(stage: number, missions: readonly StageMission[], completed = false): string | null {
  const rule = LOG_STAGE_UNLOCK_RULES.find((entry) => entry.previousStage === stage);
  if (!rule) return null;
  const next = stageName(rule.stage);
  if (isStageUnlocked(rule.stage, missions)) {
    return completed ? `${next} is unlocked.` : `${next} is unlocked. You can still finish this mission for its XP.`;
  }
  const requirement = `${logRequirement(rule)} to unlock ${next}.`;
  return completed ? requirement : `${requirement} You can finish this mission afterward.`;
}

export function stageUnlockCelebration(stages: readonly LogUnlockStage[]): string {
  const names = stages.map(stageName).join(' and ');
  return `${names} ${stages.length === 1 ? 'is' : 'are'} open. Nice work!`;
}
