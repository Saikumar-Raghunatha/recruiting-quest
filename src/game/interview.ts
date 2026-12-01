// Defines real-interview form choices and resolves reminder times on the local calendar.

import { localFollowUp } from './followUp';

export const MOCK_INTERVIEW_REQUIRED = 'Finish your mock interview first.';

export const INTERVIEW_ROUND_LABELS = {
  screen: 'Recruiter screen',
  case: 'Case',
  technical: 'Technical',
  behavioral: 'Behavioral',
  final: 'Final',
  other: 'Other',
} as const;

export type InterviewRound = keyof typeof INTERVIEW_ROUND_LABELS;
export type InterviewFormat = 'phone' | 'video' | 'onsite';
export type InterviewPrep = 'day' | 'hours' | 'both';

export function interviewReminderTime(
  date: Date, time: string | null, defaultTime: string, prep: InterviewPrep | null,
): string | null {
  return time || prep ? localFollowUp(date, time ?? defaultTime).toISOString() : null;
}
