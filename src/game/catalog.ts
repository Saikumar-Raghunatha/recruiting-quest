// Fixed reference data that's the same for every user (docs/02 §2): stages, every mission
// template (base + recommendation), approval checklists, allowed link sites, badges and the
// level table. Pure data only — no React, Supabase or AI imports (docs/07 §3), so it can be
// unit-tested with no phone or network.

export type EvidenceType = 'link' | 'log_count' | 'approval';
export type LogKind = 'application' | 'coffee_chat' | 'interview' | 'offer';

/** One of the 5 journey stages (docs/02 §7, docs/03 #6). */
export type Stage = {
  id: 1 | 2 | 3 | 4 | 5;
  name: string;
  icon: string;
};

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
  /** true for a REC_* template, created only by the mission engine (docs/02 §7). */
  isRecommendation: boolean;
  /** Shown in the tip box when AI is off, or AI fails (docs/04 §1 "Fallback"). */
  builtInTip: string;
  /** XP paid once this mission is approved/completed (docs/05 §2). Not awarded until Step 6. */
  xp: number;
};

export type BadgeDef = {
  key: string;
  name: string;
  icon: string;
  /** The "earned when" condition (docs/05 §5), shown as the badge's description. */
  description: string;
};

/** One row of the level table (docs/05 §3). */
export type LevelDef = {
  level: number;
  title: string;
  /** Total xp_total needed to reach this level. */
  xpNeeded: number;
};

/** The 5 journey stages, in order (docs/03 #6: Foundation → Network → Apply → Interview → Offer). */
export const STAGES: Stage[] = [
  { id: 1, name: 'Foundation', icon: '🏗️' },
  { id: 2, name: 'Network', icon: '☕' },
  { id: 3, name: 'Apply', icon: '📨' },
  { id: 4, name: 'Interview', icon: '🎤' },
  { id: 5, name: 'Offer', icon: '🏆' },
];

export function getStage(id: number): Stage | undefined {
  return STAGES.find((stage) => stage.id === id);
}

/**
 * Every user's starting journey (docs/04 §2). Created once at onboarding: Stage 1 missions
 * start `available`, Stages 2–5 start `locked` (missionsRepo.createBaseMissions). XP values
 * from docs/05 §2.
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
    isRecommendation: false,
    builtInTip: 'Share a Google Drive or OneDrive link set to "anyone with the link can view".',
    xp: 30,
  },
  {
    key: 'S1_RESUME_FEEDBACK',
    stage: 1,
    title: 'Get résumé feedback from your squad',
    description: "Ask a squadmate to review your résumé and confirm it's ready.",
    evidenceType: 'approval',
    targetCount: 1,
    difficulty: 2,
    isRecommendation: false,
    builtInTip: 'Ask a squadmate for 3 concrete edits, not "looks good".',
    xp: 60,
  },
  {
    key: 'S1_UPDATE_LINKEDIN',
    stage: 1,
    title: 'Update your LinkedIn',
    description: 'Bring your LinkedIn profile up to date for your target role.',
    evidenceType: 'link',
    targetCount: 1,
    difficulty: 1,
    isRecommendation: false,
    builtInTip: 'Match your headline to your target role and add your program.',
    xp: 30,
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
    isRecommendation: false,
    builtInTip: "After each chat, jot down one thing they said that stuck with you. You'll want it for your follow-up note, and it makes your next ask feel personal.",
    xp: 80,
  },
  {
    key: 'S3_APPLICATIONS_10',
    stage: 3,
    title: 'Log 10 applications',
    description: 'Log 10 applications and add a short résumé tailoring note to at least 3 of them.',
    evidenceType: 'log_count',
    logKind: 'application',
    targetCount: 10,
    difficulty: 2,
    isRecommendation: false,
    builtInTip: "Tailor the top third of your résumé to each posting's keywords.",
    xp: 120,
  },
  {
    key: 'S4_MOCK_INTERVIEW',
    stage: 4,
    title: 'Do a mock interview with a squadmate',
    description: 'Practice a full interview with a squadmate and get their feedback.',
    evidenceType: 'approval',
    targetCount: 1,
    difficulty: 2,
    isRecommendation: false,
    builtInTip: 'Use the STAR format: Situation, Task, Action, Result.',
    xp: 60,
  },
  {
    key: 'S4_REAL_INTERVIEW',
    stage: 4,
    title: 'Land your first real interview',
    description: 'Get invited to a real interview, confirmed by a squadmate who sees the invite.',
    evidenceType: 'approval',
    targetCount: 1,
    difficulty: 3,
    isRecommendation: false,
    builtInTip: 'Write down every question you were asked within an hour.',
    xp: 250,
  },
  {
    key: 'S5_LOG_OUTCOME',
    stage: 5,
    title: 'Get an offer or final decision',
    description: 'Reach an offer or final decision on an application, confirmed by a squadmate who sees it.',
    evidenceType: 'approval',
    targetCount: 1,
    difficulty: 3,
    isRecommendation: false,
    builtInTip: 'Ask for the offer in writing and the decision deadline.',
    xp: 500,
  },
];

/**
 * Recommendation mission templates (docs/04 §4). Created by the mission engine (Step 8),
 * never at onboarding. `stage` isn't specified by docs/04 for these — they show in their own
 * "Recommended for you" section, not inside a stage island (docs/03 #6) — so it's set here to
 * whichever stage the mission is thematically closest to (résumé → 1, networking → 2,
 * applying → 3, interviewing → 4); it only matters for the `user_missions.stage` NOT NULL
 * column once Step 8 inserts these rows. XP values from docs/05 §2.
 */
export const RECOMMENDATION_MISSIONS: MissionTemplate[] = [
  {
    key: 'REC_REWORK_RESUME',
    stage: 1,
    title: 'Rework your résumé',
    description: 'Revise your résumé and get a squadmate to approve it.',
    evidenceType: 'approval',
    targetCount: 1,
    difficulty: 2,
    isRecommendation: true,
    builtInTip: 'Put measurable results in your top 3 bullets.',
    xp: 60,
  },
  {
    key: 'REC_GET_REFERRALS',
    stage: 2,
    title: 'Get 2 referrals',
    description: 'Ask 2 different contacts for a referral and have a squadmate confirm their messages.',
    evidenceType: 'approval',
    targetCount: 1,
    difficulty: 3,
    isRecommendation: true,
    builtInTip: "Ask people you've had coffee chats with first.",
    xp: 250,
  },
  {
    key: 'REC_PRACTICE_BEHAVIORAL',
    stage: 4,
    title: 'Practice 3 behavioral questions with your squad',
    description: 'Run 3+ behavioral practice questions with a squadmate and get their feedback.',
    evidenceType: 'approval',
    targetCount: 1,
    difficulty: 2,
    isRecommendation: true,
    builtInTip: 'Prepare one story each for conflict, failure and leadership.',
    xp: 60,
  },
  {
    key: 'REC_PRACTICE_CASE',
    stage: 4,
    title: 'Run a case/product-sense mock',
    description: 'Run a full case or product-sense question with a squadmate and get their feedback.',
    evidenceType: 'approval',
    targetCount: 1,
    difficulty: 3,
    isRecommendation: true,
    builtInTip: 'Say your structure out loud before diving in.',
    xp: 60,
  },
  {
    key: 'REC_NETWORK_SPRINT',
    stage: 2,
    title: 'Networking sprint: 2 more coffee chats',
    description: 'Log 2 more coffee chats to keep building your network.',
    evidenceType: 'log_count',
    logKind: 'coffee_chat',
    targetCount: 2,
    difficulty: 2,
    isRecommendation: true,
    builtInTip: 'Send 5 short messages to get 2 replies.',
    xp: 60,
  },
  {
    key: 'REC_APPLICATION_PUSH',
    stage: 3,
    title: 'Application push: 5 more this week',
    description: 'Log 5 more applications this week to stay on pace.',
    evidenceType: 'log_count',
    logKind: 'application',
    targetCount: 5,
    difficulty: 2,
    isRecommendation: true,
    builtInTip: 'Batch 5 similar roles in one sitting to save tailoring time.',
    xp: 80,
  },
  {
    key: 'REC_STRETCH_ROLES',
    stage: 3,
    title: 'Apply to 3 stretch roles',
    description: 'Apply to 3 roles one level above your target and log them.',
    evidenceType: 'log_count',
    logKind: 'application',
    targetCount: 3,
    difficulty: 3,
    isRecommendation: true,
    builtInTip: '60% match is enough to apply. Pick roles one level above your target.',
    xp: 100,
  },
];

/** Every mission template, base and recommendation, for lookups by key. */
export const ALL_MISSION_TEMPLATES: MissionTemplate[] = [...BASE_MISSIONS, ...RECOMMENDATION_MISSIONS];

const MISSION_TEMPLATES_BY_KEY = new Map(ALL_MISSION_TEMPLATES.map((template) => [template.key, template]));

/** Looks up a mission template by its `user_missions.template_key`. */
export function getMissionTemplate(templateKey: string): MissionTemplate | undefined {
  return MISSION_TEMPLATES_BY_KEY.get(templateKey);
}

/**
 * Approval checklists (docs/05 §6.2): the reviewer must tick every item before Approve is
 * enabled. Keyed by template key; only approval-type missions have one. Not used until the
 * Review screen (Step 7) — kept here now because the catalog is where the docs put it.
 */
export const APPROVAL_CHECKLISTS: Partial<Record<string, string[]>> = {
  S1_RESUME_FEEDBACK: [
    'I opened the résumé link',
    'My comment is specific: what works well, and what to change (or why no changes are needed)',
    'The résumé targets the stated role',
  ],
  S4_MOCK_INTERVIEW: [
    'We did a live mock of 20+ minutes',
    'I asked at least 3 questions',
    'My comment names specific strengths and what to improve',
  ],
  S4_REAL_INTERVIEW: [
    'I saw the interview invite or calendar email',
    'The company and date match what was logged',
  ],
  S5_LOG_OUTCOME: ['I saw the offer or final decision email', 'The company matches what was logged'],
  REC_REWORK_RESUME: ['I opened the new résumé link', 'The top bullets now show measurable results'],
  REC_GET_REFERRALS: ['I saw 2 messages where someone agreed to refer', 'They are from 2 different people'],
  REC_PRACTICE_BEHAVIORAL: ['We practiced 3+ behavioral questions', 'I gave feedback using STAR'],
  REC_PRACTICE_CASE: ['We ran a full case or product-sense question', 'I gave feedback on structure'],
};

/**
 * Allowed link sites per mission (docs/05 §6.4): before a link is accepted, it must start
 * with https:// and match one of these hostnames. Only missions with a link (either as the
 * evidence itself, or as the optional attachment on an approval mission) have an entry.
 */
export const ALLOWED_LINK_SITES: Partial<Record<string, string[]>> = {
  S1_UPDATE_LINKEDIN: ['linkedin.com'],
  S1_UPLOAD_RESUME: ['drive.google.com', 'docs.google.com', 'onedrive.live.com', '1drv.ms', 'dropbox.com'],
  S1_RESUME_FEEDBACK: ['drive.google.com', 'docs.google.com', 'onedrive.live.com', '1drv.ms', 'dropbox.com'],
  REC_REWORK_RESUME: ['drive.google.com', 'docs.google.com', 'onedrive.live.com', '1drv.ms', 'dropbox.com'],
};

/** Badge definitions (docs/05 §5). Earning one never gives XP (keeps the XP table simple). */
export const BADGES: BadgeDef[] = [
  { key: 'FIRST_APPLICATION', name: 'First Application', icon: '📨', description: '≥ 1 application logged' },
  { key: 'NETWORKER', name: 'Networker', icon: '☕', description: '≥ 3 coffee chats logged' },
  { key: 'TEN_APPS_CLUB', name: '10 Apps Club', icon: '🔟', description: '≥ 10 applications logged' },
  { key: 'FIRST_INTERVIEW', name: 'Foot in the Door', icon: '🎤', description: 'S4_REAL_INTERVIEW approved' },
  { key: 'SQUAD_HELPER', name: 'Squad Helper', icon: '🤝', description: 'reviewed ≥ 3 requests (approve or reject)' },
  { key: 'ON_FIRE', name: 'On Fire', icon: '🔥', description: 'daily streak ≥ 7' },
  { key: 'STEADY', name: 'Steady Climber', icon: '📅', description: 'weekly streak ≥ 4' },
  { key: 'OFFER_UNLOCKED', name: 'Offer Unlocked', icon: '🏆', description: 'S5_LOG_OUTCOME approved' },
];

/** Looks up a badge definition by its `user_badges.badge_key`. */
export function getBadgeDef(badgeKey: string): BadgeDef | undefined {
  return BADGES.find((badge) => badge.key === badgeKey);
}

/** Level table (docs/05 §3): total xp_total needed to reach each level. */
export const LEVELS: LevelDef[] = [
  { level: 1, title: 'Rookie', xpNeeded: 0 },
  { level: 2, title: 'Explorer', xpNeeded: 100 },
  { level: 3, title: 'Connector', xpNeeded: 250 },
  { level: 4, title: 'Applicant', xpNeeded: 450 },
  { level: 5, title: 'Contender', xpNeeded: 700 },
  { level: 6, title: 'Interviewer', xpNeeded: 1000 },
  { level: 7, title: 'Finalist', xpNeeded: 1400 },
  { level: 8, title: 'Closer', xpNeeded: 1900 },
  { level: 9, title: 'Offer Hunter', xpNeeded: 2500 },
  { level: 10, title: 'Legend', xpNeeded: 3200 },
];
