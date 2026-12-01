// Chooses mission copy and marks each visible AI field (docs/04 §7).

import { getMissionTemplate } from './catalog';
import { APPLICATION_TAILORING_MISSION } from './missionProgress';

type MissionCopy = {
  templateKey: string;
  title: string;
  aiTitle: string | null;
  aiTip: string | null;
};

function roleExamples(targetRole: string | null) {
  switch (targetRole) {
    case 'Data Analyst':
      return {
        project: 'built a dashboard that helped a team make a decision',
        interview: 'Explain why you chose a metric and how you checked the underlying data.',
      };
    case 'Data Scientist':
      return {
        project: 'evaluated a model against a baseline',
        interview: 'Walk through your model, how you validated it, and one trade-off you made.',
      };
    case 'Product Analyst':
      return {
        project: 'used a product experiment to guide a decision',
        interview: 'Explain the product hypothesis, how you chose a success metric, and what you recommended.',
      };
    default:
      return {
        project: 'used a skill mentioned in the job description',
        interview: 'Use a project from your experience to answer a question based on the job description.',
      };
  }
}

function getRoleTip(templateKey: string, targetRole: string | null): string | null {
  const { project, interview } = roleExamples(targetRole);
  switch (templateKey) {
    case 'S1_RESUME_FEEDBACK':
      return `Ask your reviewer for three specific edits. Start with a bullet about how you ${project}.`;
    case 'S1_UPDATE_LINKEDIN':
      return `Use your target job title in your headline. In About, show how you ${project}.`;
    case 'REC_REWORK_RESUME':
      return `Lead with a measurable example of how you ${project}.`;
    case 'REC_APPLICATION_PUSH':
      return `Group similar postings. For each application, adapt a bullet about how you ${project}.`;
    case 'REC_STRETCH_ROLES':
      return `Pick roles one level above your target. Show how you ${project}.`;
    case 'REC_PRACTICE_CASE':
      return interview;
    case 'REC_PRACTICE_BEHAVIORAL':
      return `Use STAR to describe how you ${project}. Include a setback and what you learned.`;
    default:
      return null;
  }
}

export function getMissionTitle(mission: Pick<MissionCopy, 'templateKey' | 'title' | 'aiTitle'>, aiEnabled: boolean): string {
  if (mission.templateKey === 'S4_MOCK_INTERVIEW') return 'Mock Interview Quest';
  return aiEnabled && mission.aiTitle ? `✨ ${mission.aiTitle}` : mission.title;
}

export function getMissionCopy(mission: MissionCopy, aiEnabled: boolean, targetRole: string | null) {
  if (mission.templateKey === APPLICATION_TAILORING_MISSION) {
    return {
      title: 'Launch 10 Applications',
      tip: 'Tailor one résumé bullet to each posting. Mirror one keyword from the job description and lead with your strongest relevant result.',
    };
  }

  if (mission.templateKey === 'S4_MOCK_INTERVIEW' || mission.templateKey === 'S4_REAL_INTERVIEW') {
    return {
      title: getMissionTitle(mission, aiEnabled),
      tip: getMissionTemplate(mission.templateKey)?.builtInTip ?? '',
    };
  }

  const roleTip = getRoleTip(mission.templateKey, targetRole);
  const generalTip = mission.templateKey !== 'S2_COFFEE_CHATS_3' && aiEnabled && mission.aiTip
    ? `✨ ${mission.aiTip}`
    : getMissionTemplate(mission.templateKey)?.builtInTip ?? '';

  return {
    title: getMissionTitle(mission, aiEnabled),
    tip: roleTip ?? generalTip,
  };
}
