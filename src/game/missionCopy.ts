// Chooses mission copy and marks each visible AI field (docs/04 §7).

import { getMissionTemplate } from './catalog';

type MissionCopy = {
  templateKey: string;
  title: string;
  aiTitle: string | null;
  aiTip: string | null;
};

export function getMissionTitle(mission: Pick<MissionCopy, 'title' | 'aiTitle'>, aiEnabled: boolean): string {
  return aiEnabled && mission.aiTitle ? `✨ ${mission.aiTitle}` : mission.title;
}

export function getMissionCopy(mission: MissionCopy, aiEnabled: boolean) {
  return {
    title: getMissionTitle(mission, aiEnabled),
    tip: aiEnabled && mission.aiTip ? `✨ ${mission.aiTip}` : getMissionTemplate(mission.templateKey)?.builtInTip ?? '',
  };
}
