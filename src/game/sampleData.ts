// Builds both demo histories and replays their log, mission, and streak XP rules.

import { getMissionTemplate } from './catalog';
import type { StatsApplicationStatus } from './stats';
import { MILESTONE_REASON, MILESTONE_XP, updateStreaks, type Milestone } from './streaks';
import { levelFor, PER_ENTRY_REASON, PER_ENTRY_REASON_PREFIX, perEntryXp, xpForMission, type PerEntryKind, type XpLedgerEvent } from './xp';
import { localDay, mondayOf, parseLocalDateString, toLocalDateString } from '@/utils/dates';

type SampleApplication = {
  company: string;
  role: string;
  jobUrl: string;
  tailoringNote: string | null;
  status: StatsApplicationStatus;
  appliedOn: string;
  createdAt: string;
};

type SampleCoffeeChat = {
  company: string;
  personName: string;
  notes: string;
  chatDate: string;
  createdAt: string;
};

const SAMPLE_TAILORING_NOTES = [
  'Moved my reporting project higher to match the role’s analytics responsibilities.',
  'Added a résumé bullet about explaining trends to a nontechnical team.',
  'Highlighted my data cleanup project and quantified the time it saved.',
];

type SampleInterview = {
  company: string;
  round: 'screen' | 'behavioral' | 'technical';
  outcome: 'failed' | 'pending';
  interviewDate: string;
  createdAt: string;
};

type SampleCompletion = {
  templateKey: string;
  completedAt: string;
  evidence: { type: 'link' | 'approval' | 'log_count'; url?: string; note?: string };
};

type ReplayEvent = XpLedgerEvent & { templateKey?: string };

type SampleActions = {
  applications: SampleApplication[];
  coffeeChats: SampleCoffeeChat[];
  interviews: SampleInterview[];
  completions: SampleCompletion[];
};

export type SampleHistory = SampleActions & {
  userId: string;
  xpEvents: ReplayEvent[];
  feedItems: {
    type: 'mission_completed' | 'badge_earned' | 'level_up';
    createdAt: string;
  }[];
};

const A_COMPANIES = [
  ['Dell', 'Data Analyst Intern'], ['Indeed', 'Product Analyst Intern'],
  ['H-E-B', 'Data Analyst Intern'], ['Oracle', 'Business Analyst Intern'],
  ['Tesla', 'Data Analyst Intern'], ['USAA', 'Data Analyst Intern'],
  ['Charles Schwab', 'Analytics Intern'], ['Whole Foods Market', 'BI Intern'], ['Visa', 'Data Science Intern'],
  ['Apple', 'Data Analyst Intern'], ['Expedia', 'Product Analyst Intern'], ['Atlassian', 'Data Analyst Intern'],
  ['Bumble', 'Data Analyst Intern'], ['Q2', 'Analytics Intern'], ['Spotify', 'Data Analyst Intern'],
  ['Amazon', 'Business Analyst Intern'], ['Meta', 'Data Science Intern'], ['Salesforce', 'Data Analyst Intern'],
] as const;
const B_COMPANIES = [
  'Microsoft', 'IBM', 'Google', 'Capital One', 'Deloitte', 'Accenture',
  'Walmart', 'Target', 'PayPal', 'Intuit', 'Adobe', 'Airbnb',
];

function offset(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function eventDay(event: XpLedgerEvent): string {
  return toLocalDateString(new Date(event.createdAt));
}

type SavedStreakDays = { activeDays: string[]; frozenDays: string[] };

function earnedStreakXp(events: XpLedgerEvent[], sampleDays: string[], saved?: SavedStreakDays): ReplayEvent[] {
  const byDay = new Map<string, XpLedgerEvent[]>();
  for (const event of events) {
    const day = eventDay(event);
    const entries = byDay.get(day) ?? [];
    entries.push(event);
    byDay.set(day, entries);
  }

  const paid = new Set<string>();
  const milestones: { key: string; event: ReplayEvent }[] = [];
  let dailyRun = '';
  let weeklyRun = '';
  let freezeUsed = false;
  let state = { dailyStreak: 0, weeklyStreak: 0, lastActiveDate: null as string | null };
  const qualifyingReasons = new Set([
    PER_ENTRY_REASON.application, PER_ENTRY_REASON.coffee_chat, PER_ENTRY_REASON.interview,
  ]);
  const ledgerDays = [...byDay].filter(([, entries]) => entries.some(({ reason }) =>
    qualifyingReasons.has(reason) || reason.startsWith('Completed: '),
  )).map(([day]) => day);
  const activeDays = [...new Set([...(saved?.activeDays ?? ledgerDays), ...sampleDays])].sort();
  const freezes = new Set(saved?.frozenDays);
  for (const day of activeDays) {
    const date = parseLocalDateString(day);
    const yesterday = toLocalDateString(offset(date, -1));
    const bridge = !freezeUsed && freezes.has(yesterday) && state.lastActiveDate === toLocalDateString(offset(date, -2));
    const result = updateStreaks(state, date, bridge ? yesterday : undefined);
    if (result.dailyStreak === 1) {
      dailyRun = day;
      freezeUsed = false;
    }
    if (bridge) freezeUsed = true;
    const week = toLocalDateString(mondayOf(parseLocalDateString(day)));
    if (result.weeklyStreak === 1) {
      weeklyRun = week;
    }
    const runKey = (milestone: Milestone) =>
      `${milestone}:${milestone.startsWith('daily_') ? dailyRun : weeklyRun}`;
    const entries = byDay.get(day) ?? [];
    for (const milestone of Object.keys(MILESTONE_REASON) as Milestone[]) {
      if (entries.some(({ reason }) => reason === MILESTONE_REASON[milestone])) paid.add(runKey(milestone));
    }
    for (const milestone of result.milestones) {
      const createdAt = entries.map((entry) => entry.createdAt).sort()[0] ?? date.toISOString();
      milestones.push({
        key: runKey(milestone),
        event: { amount: MILESTONE_XP[milestone], reason: MILESTONE_REASON[milestone], createdAt },
      });
    }
    state = result;
  }

  return milestones.filter(({ key }) => !paid.has(key)).map(({ event }) => event);
}

export function replaySampleXp(
  sample: SampleActions, existing: XpLedgerEvent[] = [], savedStreak?: SavedStreakDays,
): ReplayEvent[] {
  const perDay = new Map<string, number>();
  for (const event of existing) {
    if (!event.reason.startsWith(PER_ENTRY_REASON_PREFIX)) continue;
    const day = eventDay(event);
    perDay.set(day, (perDay.get(day) ?? 0) + event.amount);
  }

  const events: ReplayEvent[] = [];
  function addEntries(entries: { createdAt: string }[], kind: PerEntryKind) {
    for (const { createdAt } of entries) {
      const day = toLocalDateString(new Date(createdAt));
      const earned = perDay.get(day) ?? 0;
      const amount = perEntryXp(kind, earned);
      if (amount === 0) continue;
      events.push({ amount, reason: PER_ENTRY_REASON[kind], createdAt });
      perDay.set(day, earned + amount);
    }
  }
  addEntries(sample.applications, 'application');
  addEntries(sample.coffeeChats, 'coffee_chat');
  addEntries(sample.interviews, 'interview');

  for (const { templateKey, completedAt } of sample.completions) {
    events.push({
      amount: xpForMission(templateKey), reason: `Completed: ${getMissionTemplate(templateKey)!.title}`,
      createdAt: completedAt, templateKey,
    });
  }
  const sampleDays = [
    ...sample.applications.map(({ createdAt }) => createdAt),
    ...sample.coffeeChats.map(({ createdAt }) => createdAt),
    ...sample.interviews.map(({ createdAt }) => createdAt),
    ...sample.completions.map(({ completedAt }) => completedAt),
  ].map((timestamp) => toLocalDateString(new Date(timestamp)));
  events.push(...earnedStreakXp([...existing, ...events], sampleDays, savedStreak));
  return events.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function buildHistory(userId: string, today: Date, variant: 'A' | 'B'): SampleHistory {
  const isA = variant === 'A';
  const monday = mondayOf(today);
  const recentDays = [offset(today, -2), offset(today, -1), localDay(today)];
  const dayBeforeStreak = offset(today, -3).getTime();
  const weekStarts = [-21, -14, -7, 0].map((days) => offset(monday, days));
  const historicalDays = weekStarts.slice(0, 3).map((start) =>
    [0, 1, 3, 4].map((day) => offset(start, day)).filter((date) => date.getTime() !== dayBeforeStreak));
  const weeklyCounts = isA ? [4, 5, 6, 3] : [3, 3, 4, 2];
  const companies = isA ? A_COMPANIES : B_COMPANIES.map((company) => [company, 'Data Analyst Intern'] as const);
  const applications: SampleApplication[] = [];
  for (const [week, start] of weekStarts.entries()) {
    const inWeek = recentDays.filter((date) => mondayOf(date).getTime() === start.getTime());
    const slots = week === 3
      ? inWeek.reverse()
      : [...new Set([...inWeek, ...historicalDays[week]].map((date) => date.getTime()))].map((time) => new Date(time));
    const dates = Array.from({ length: weeklyCounts[week] }, (_, index) => slots[index % slots.length]).sort(
      (a, b) => a.getTime() - b.getTime(),
    );
    for (const date of dates) {
      const [company, role] = companies[applications.length];
      const slug = company.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const status = company === 'H-E-B' ? 'responded'
        : ['Microsoft', 'Capital One', 'Intuit'].includes(company) ? 'interviewing' : 'applied';
      applications.push({
        company, role, status, jobUrl: `https://careers.example.com/${slug}`,
        tailoringNote: SAMPLE_TAILORING_NOTES[applications.length] ?? null,
        appliedOn: toLocalDateString(date), createdAt: date.toISOString(),
      });
    }
  }

  const chatPeople = isA ? [
    ['Ana R.', 'Dell', 'Spoke with an alumna about the analytics team.'],
    ['Sam T.', 'H-E-B', 'Asked a manager how the team uses data.'],
    ['Mina L.', 'Indeed', 'Caught up with a classmate about their internship.'],
  ] : [
    ['Leah M.', 'Microsoft', 'Asked about the interview process.'],
    ['Ravi K.', 'Capital One', 'Discussed the team’s analytics work.'],
    ['Jules P.', 'Target', 'Asked how they moved into analytics.'],
    ['Nora D.', 'Intuit', 'Discussed onboarding and the team.'],
  ];
  const coffeeChats = chatPeople.map(([personName, company, notes], week) => {
    const date = week === 3
      ? recentDays.find((day) => day >= monday)!
      : historicalDays[week][2];
    return { personName, company, notes, chatDate: toLocalDateString(date), createdAt: date.toISOString() };
  });

  const interviewDetails = [
    { company: 'Microsoft', round: 'screen', outcome: 'failed' },
    { company: 'Capital One', round: 'behavioral', outcome: 'failed' },
    { company: 'Intuit', round: 'technical', outcome: 'pending' },
  ] as const;
  const interviews: SampleInterview[] = isA ? [] : interviewDetails.map(({ company, round, outcome }, index) => {
    const { chatDate, createdAt } = coffeeChats[index + 1];
    return { company, round, outcome, interviewDate: chatDate, createdAt };
  });

  const stageOne = applications[0].createdAt;
  const thirdChat = coffeeChats[2].createdAt;
  const tenApps = [applications[9].createdAt, thirdChat].sort()[1];
  const completions: SampleCompletion[] = [
    { templateKey: 'S1_UPLOAD_RESUME', completedAt: stageOne,
      evidence: { type: 'link', url: 'https://drive.google.com/sample-resume' } },
    { templateKey: 'S1_UPDATE_LINKEDIN', completedAt: stageOne,
      evidence: { type: 'link', url: 'https://www.linkedin.com/in/sample' } },
    { templateKey: 'S1_RESUME_FEEDBACK', completedAt: stageOne,
      evidence: { type: 'approval', note: 'Sample data' } },
    { templateKey: 'S2_COFFEE_CHATS_3', completedAt: thirdChat,
      evidence: { type: 'log_count', note: 'Count reached 3' } },
    { templateKey: 'S3_APPLICATIONS_10', completedAt: tenApps,
      evidence: { type: 'log_count', note: 'Logged 10 applications with 3 tailoring notes' } },
  ];

  const actions = { applications, coffeeChats, interviews, completions };
  const xpEvents = replaySampleXp(actions);
  let total = 0;
  const levelFour = xpEvents.find(({ amount }) => {
    total += amount;
    return levelFor(total) >= 4;
  })!;
  return {
    userId, ...actions, xpEvents,
    feedItems: [
      { type: 'mission_completed', createdAt: tenApps },
      { type: 'badge_earned', createdAt: applications[9].createdAt },
      { type: 'level_up', createdAt: levelFour.createdAt },
    ],
  };
}

export function buildVariantA(userId: string, today: Date): SampleHistory {
  return buildHistory(userId, today, 'A');
}

export function buildVariantB(userId: string, today: Date): SampleHistory {
  return buildHistory(userId, today, 'B');
}
