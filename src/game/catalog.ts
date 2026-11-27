// Fixed reference data that's the same for every user (docs/02 §2): the starting mission
// templates (docs/04 §2). Pure data only — no React, Supabase or AI imports (docs/07 §3), so
// it can be unit-tested with no phone or network. Stage names/icons and recommended-mission
// templates are added in later steps, once something actually needs them.

export type EvidenceType = 'link' | 'log_count' | 'approval';
export type LogKind = 'application' | 'coffee_chat' | 'interview' | 'offer';

export type MissionTemplate = {
  key: string;
  stage: 1 | 2 | 3 | 4 | 5;
  title: string;
  /** Rule-based description, always shown on Mission detail (docs/02 §4.3). */
  description: string;
  evidenceType: EvidenceType;
  /** Only set when evidenceType is 'log_count'. */
  logKind?: LogKind;
  targetCount: number;
  difficulty: 1 | 2 | 3;
  /** Shown in the tip box when AI is off, or AI fails (docs/04 §1 "Fallback"). */
  builtInTip: string;
};

/**
 * Every user's starting journey (docs/04 §2). Created once at onboarding: Stage 1 missions
 * start `available`, Stages 2–5 start `locked` (missionsRepo.createBaseMissions).
 */
export const BASE_MISSIONS: MissionTemplate[] = [
  {
    key: 'S1_UPLOAD_RESUME',
    stage: 1,
    title: 'Upload your résumé',
    description: 'Share a link to your résumé so your squad and the app can see it.',
    evidenceType: 'link',
    targetCount: 1,
    difficulty: 1,
    builtInTip: 'Share a Google Drive or OneDrive link set to "anyone with the link can view".',
  },
  {
    key: 'S1_RESUME_FEEDBACK',
    stage: 1,
    title: 'Get résumé feedback from your squad',
    description: "Ask a squadmate to review your résumé and confirm it's ready.",
    evidenceType: 'approval',
    targetCount: 1,
    difficulty: 2,
    builtInTip: 'Ask a squadmate for 3 concrete edits, not "looks good".',
  },
  {
    key: 'S1_UPDATE_LINKEDIN',
    stage: 1,
    title: 'Update your LinkedIn',
    description: 'Bring your LinkedIn profile up to date for your target role.',
    evidenceType: 'link',
    targetCount: 1,
    difficulty: 1,
    builtInTip: 'Match your headline to your target role and add your program.',
  },
  {
    key: 'S2_COFFEE_CHATS_3',
    stage: 2,
    title: 'Log 3 coffee chats',
    description: 'Reach out to alumni or people at your target companies and log 3 conversations.',
    evidenceType: 'log_count',
    logKind: 'coffee_chat',
    targetCount: 3,
    difficulty: 2,
    builtInTip: 'Alumni from your program reply most often. Ask for 15 minutes, not a job.',
  },
  {
    key: 'S3_APPLICATIONS_10',
    stage: 3,
    title: 'Log 10 applications',
    description: 'Apply to 10 roles that match your target and log each one.',
    evidenceType: 'log_count',
    logKind: 'application',
    targetCount: 10,
    difficulty: 2,
    builtInTip: "Tailor the top third of your résumé to each posting's keywords.",
  },
  {
    key: 'S4_MOCK_INTERVIEW',
    stage: 4,
    title: 'Do a mock interview with a squadmate',
    description: 'Practice a full interview with a squadmate and get their feedback.',
    evidenceType: 'approval',
    targetCount: 1,
    difficulty: 2,
    builtInTip: 'Use the STAR format: Situation, Task, Action, Result.',
  },
  {
    key: 'S4_REAL_INTERVIEW',
    stage: 4,
    title: 'Land your first real interview',
    description: 'Get invited to a real interview, confirmed by a squadmate who sees the invite.',
    evidenceType: 'approval',
    targetCount: 1,
    difficulty: 3,
    builtInTip: 'Write down every question you were asked within an hour.',
  },
  {
    key: 'S5_LOG_OUTCOME',
    stage: 5,
    title: 'Get an offer or final decision',
    description: 'Reach an offer or final decision on an application, confirmed by a squadmate who sees it.',
    evidenceType: 'approval',
    targetCount: 1,
    difficulty: 3,
    builtInTip: 'Ask for the offer in writing and the decision deadline.',
  },
];
