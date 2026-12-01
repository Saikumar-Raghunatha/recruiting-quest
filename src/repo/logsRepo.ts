// Reads and writes application, coffee chat and interview logs.

import type { ApplicationSource } from '@/game/application';
import { validateCoffeeChat, type CoffeeChatFields, type CoffeeChatOrigin } from '@/game/coffeeChat';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';
import { parseLocalDateString, toLocalDateString } from '@/utils/dates';
import { UserFacingError } from '@/utils/userFacingError';

/** Read full histories in stable pages so dashboard totals are not capped by PostgREST. */
async function listLogRows<Row>(
  table: 'my_applications' | 'coffee_chats' | 'interviews',
  dateColumn: 'applied_on' | 'chat_date' | 'interview_date',
  userId: string,
  label: string,
): Promise<Row[]> {
  const rows: Row[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq('user_id', userId)
      .order(dateColumn, { ascending: false })
      .order('created_at', { ascending: false })
      .order('id')
      .range(offset, offset + pageSize - 1);

    if (error) {
      logSupabaseError(`logsRepo.listLogRows (${table})`, error);
      throw new UserFacingError(`Could not load your ${label}. Check your connection and try again.`);
    }
    rows.push(...(data as Row[]));
    if (data.length < pageSize) return rows;
  }
}

/** The three kinds the Log tab and the log-entry modal work with (docs/03 #7, #12). */
export type LogEntryKind = 'application' | 'coffee_chat' | 'interview';

export type ApplicationStatus = 'applied' | 'responded' | 'interviewing' | 'rejected' | 'offer';

/** One row from `applications` (docs/02 §4.6), converted to camelCase. */
export type Application = {
  id: string;
  userId: string;
  company: string;
  role: string;
  jobUrl: string | null;
  jobLink: string | null;
  tailoringNote: string | null;
  source: ApplicationSource | null;
  contact: string | null;
  deadline: string | null;
  followUpAt: string | null;
  followUpDone: boolean;
  appliedOn: string;
  status: ApplicationStatus;
  createdAt: string;
  updatedAt: string;
};

type ApplicationRow = {
  id: string;
  user_id: string;
  company: string;
  role: string;
  job_url: string | null;
  tailoring_note?: string | null;
  source?: ApplicationSource | null;
  contact?: string | null;
  deadline?: string | null;
  follow_up_at?: string | null;
  follow_up_done?: boolean;
  applied_on: string;
  status: ApplicationStatus;
  created_at: string;
  updated_at: string;
};

function toApplication(row: ApplicationRow): Application {
  return {
    id: row.id,
    userId: row.user_id,
    company: row.company,
    role: row.role,
    jobUrl: row.job_url,
    jobLink: row.job_url,
    tailoringNote: row.tailoring_note ?? null,
    source: row.source ?? null,
    contact: row.contact ?? null,
    deadline: row.deadline ?? null,
    followUpAt: row.follow_up_at ?? null,
    followUpDone: row.follow_up_done ?? false,
    appliedOn: row.applied_on,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export type ApplicationInput = Pick<Application,
  'company' | 'role' | 'jobLink' | 'tailoringNote' | 'appliedOn' | 'status' | 'source' | 'contact' |
  'deadline' | 'followUpAt' | 'followUpDone'>;

export class DuplicateApplicationError extends UserFacingError {
  constructor() {
    super('Looks like you already logged this. Save anyway?');
  }
}

/** Newest first, by the date the user applied (not when the row was logged). */
export async function listMyApplications(userId: string): Promise<Application[]> {
  return (await listLogRows<ApplicationRow>('my_applications', 'applied_on', userId, 'applications')).map(toApplication);
}

export async function getApplication(id: string): Promise<Application | null> {
  const { data, error } = await supabase.from('my_applications').select('*').eq('id', id).maybeSingle();

  if (error) {
    logSupabaseError('logsRepo.getApplication', error);
    throw new UserFacingError('Could not load that application. Check your connection and try again.');
  }

  return data ? toApplication(data as ApplicationRow) : null;
}

export async function saveApplication(id: string | null, input: ApplicationInput, allowDuplicate = false) {
  const { data, error } = await supabase.rpc('save_my_application', {
    entry_id: id,
    details: {
      company: input.company.trim(), role: input.role.trim(), job_url: input.jobLink,
      tailoring_note: input.tailoringNote?.trim() || null,
      applied_on: input.appliedOn, status: input.status, source: input.source,
      contact: input.contact?.trim() || null, deadline: input.deadline,
      follow_up_at: input.followUpAt, follow_up_done: input.followUpDone,
    },
    allow_duplicate: allowDuplicate,
    local_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  });

  if (error) {
    if (error.code === '23505' && error.message === 'DUPLICATE_APPLICATION') throw new DuplicateApplicationError();
    logSupabaseError('logsRepo.saveApplication', error);
    throw new UserFacingError('Could not save that application. Check your connection and try again.');
  }
  const result = data as { application: ApplicationRow; milestone_xp: number; total: number; status_changed: boolean; counts_as_new: boolean };
  return { application: toApplication(result.application), milestoneXp: result.milestone_xp, total: result.total, statusChanged: result.status_changed, countsAsNew: result.counts_as_new };
}

export async function updateApplicationFollowUp(id: string, at: string | null, done: boolean): Promise<void> {
  const { error } = await supabase.from('applications').update({ follow_up_at: at, follow_up_done: done })
    .eq('id', id).select('id').single();
  if (error) {
    logSupabaseError('logsRepo.updateApplicationFollowUp', error);
    throw new UserFacingError('Could not update this reminder. Check your connection and try again.');
  }
}

export async function deleteApplication(id: string): Promise<void> {
  const { error } = await supabase.from('applications').delete().eq('id', id);

  if (error) {
    logSupabaseError('logsRepo.deleteApplication', error);
    throw new UserFacingError('Could not delete that application. Check your connection and try again.');
  }
}

/**
 * Dev tools "Add 15 test applications" (docs/08 Step 8, Me tab): inserts `count` `applied`
 * applications dated today, in one batch — the quickest way to get R1's "≥ 15 applications"
 * threshold without typing each one by hand. Only shown when EXPO_PUBLIC_DEV_TOOLS is true
 * (AGENTS.md §7).
 */
export async function createTestApplications(userId: string, count: number): Promise<void> {
  const today = toLocalDateString(new Date());
  const rows = Array.from({ length: count }, (_, index) => ({
    user_id: userId,
    company: `Test Co ${index + 1}`,
    role: 'Test Role',
    job_url: null,
    applied_on: today,
    status: 'applied' satisfies ApplicationStatus,
  }));

  const { error } = await supabase.from('applications').insert(rows);

  if (error) {
    logSupabaseError('logsRepo.createTestApplications', error);
    throw new UserFacingError('Could not add test applications. Check your connection and try again.');
  }
}

/** One row from `coffee_chats` (docs/02 §4.7), converted to camelCase. */
export type CoffeeChat = {
  id: string;
  userId: string;
  personName: string;
  company: string;
  chatDate: string;
  role: string | null;
  howWeMet: CoffeeChatOrigin | null;
  followUpDate: string | null;
  thankYouSent: boolean;
  notes: string | null;
  createdAt: string;
};

type CoffeeChatRow = {
  id: string;
  user_id: string;
  person_name: string;
  company: string;
  chat_date: string;
  role_title: string | null;
  how_we_met: CoffeeChatOrigin | null;
  follow_up_date: string | null;
  thank_you_sent: boolean;
  notes: string | null;
  created_at: string;
};

function toCoffeeChat(row: CoffeeChatRow): CoffeeChat {
  return {
    id: row.id,
    userId: row.user_id,
    personName: row.person_name,
    company: row.company,
    chatDate: row.chat_date,
    role: row.role_title ?? null,
    howWeMet: row.how_we_met ?? null,
    followUpDate: row.follow_up_date ?? null,
    thankYouSent: row.thank_you_sent ?? false,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

export class DuplicateCoffeeChatError extends UserFacingError {
  constructor(readonly match: { person_name: string; company: string; chat_date: string }) {
    const date = parseLocalDateString(match.chat_date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    super(`You've already logged a chat with ${match.person_name} at ${match.company} on ${date}. Add another?`);
  }
}

function coffeeChatColumns(input: CoffeeChatFields) {
  const message = Object.values(validateCoffeeChat(input))[0];
  if (message) throw new UserFacingError(message);
  return {
    person_name: input.personName.trim(),
    company: input.company.trim(),
    chat_date: input.chatDate,
    role_title: input.role.trim() || null,
    how_we_met: input.howWeMet,
    follow_up_date: input.followUpDate,
    notes: input.notes.trim() || null,
    thank_you_sent: input.thankYouSent,
  };
}

export async function listMyCoffeeChats(userId: string): Promise<CoffeeChat[]> {
  return (await listLogRows<CoffeeChatRow>('coffee_chats', 'chat_date', userId, 'coffee chats')).map(toCoffeeChat);
}

export async function getCoffeeChat(id: string): Promise<CoffeeChat | null> {
  const { data, error } = await supabase.from('coffee_chats').select('*').eq('id', id).maybeSingle();

  if (error) {
    logSupabaseError('logsRepo.getCoffeeChat', error);
    throw new UserFacingError('Could not load that coffee chat. Check your connection and try again.');
  }

  return data ? toCoffeeChat(data as CoffeeChatRow) : null;
}

export async function saveCoffeeChat(id: string | null, input: CoffeeChatFields, allowDuplicate = false) {
  const { data, error } = await supabase.rpc('save_my_coffee_chat', {
    entry_id: id, details: coffeeChatColumns(input), allow_duplicate: allowDuplicate,
  });
  if (error) {
    logSupabaseError('logsRepo.saveCoffeeChat', error);
    throw new UserFacingError('Could not save that coffee chat. Check your connection and try again.');
  }
  if (data.duplicate) throw new DuplicateCoffeeChatError(data.duplicate);
  return { coffeeChat: toCoffeeChat(data.coffee_chat as CoffeeChatRow), countsAsNew: Boolean(data.counts_as_new) };
}

export async function mergeLogEntries(kind: 'coffee_chat' | 'application', keepId: string, removeIds: string[], keepChatReminder: boolean) {
  const { data, error } = await supabase.rpc('merge_my_log_entries', {
    entry_kind: kind, keep_id: keepId, remove_ids: removeIds, keep_chat_reminder: keepChatReminder,
  });
  if (error) {
    logSupabaseError('logsRepo.mergeLogEntries', error);
    throw new UserFacingError('Could not merge these entries. Reopen duplicate review and try again.');
  }
  return kind === 'coffee_chat'
    ? { kind, entry: toCoffeeChat(data as CoffeeChatRow) } as const
    : { kind, entry: toApplication(data as ApplicationRow) } as const;
}

export async function markCoffeeChatThankYouSent(userId: string, id: string): Promise<void> {
  const { error } = await supabase.from('coffee_chats').update({ thank_you_sent: true })
    .eq('id', id).eq('user_id', userId).select('id').single();
  if (error) {
    logSupabaseError('logsRepo.markCoffeeChatThankYouSent', error);
    throw new UserFacingError('Could not mark the thank-you as sent. Try again.');
  }
}

export async function deleteCoffeeChat(id: string): Promise<void> {
  const { error } = await supabase.from('coffee_chats').delete().eq('id', id);

  if (error) {
    logSupabaseError('logsRepo.deleteCoffeeChat', error);
    throw new UserFacingError('Could not delete that coffee chat. Check your connection and try again.');
  }
}

export type InterviewRound = 'screen' | 'technical' | 'behavioral' | 'case' | 'final';
export type InterviewOutcome = 'pending' | 'passed' | 'failed';

/** One row from `interviews` (docs/02 §4.8), converted to camelCase. */
export type Interview = {
  id: string;
  userId: string;
  applicationId: string | null;
  company: string;
  interviewDate: string;
  round: InterviewRound;
  outcome: InterviewOutcome;
  createdAt: string;
};

type InterviewRow = {
  id: string;
  user_id: string;
  application_id: string | null;
  company: string;
  interview_date: string;
  round: InterviewRound;
  outcome: InterviewOutcome;
  created_at: string;
};

function toInterview(row: InterviewRow): Interview {
  return {
    id: row.id,
    userId: row.user_id,
    applicationId: row.application_id,
    company: row.company,
    interviewDate: row.interview_date,
    round: row.round,
    outcome: row.outcome,
    createdAt: row.created_at,
  };
}

export type NewInterviewInput = {
  applicationId: string | null;
  company: string;
  interviewDate: string;
  round: InterviewRound;
  outcome: InterviewOutcome;
};

export async function listMyInterviews(userId: string): Promise<Interview[]> {
  return (await listLogRows<InterviewRow>('interviews', 'interview_date', userId, 'interviews')).map(toInterview);
}

export async function getInterview(id: string): Promise<Interview | null> {
  const { data, error } = await supabase.from('interviews').select('*').eq('id', id).maybeSingle();

  if (error) {
    logSupabaseError('logsRepo.getInterview', error);
    throw new UserFacingError('Could not load that interview. Check your connection and try again.');
  }

  return data ? toInterview(data as InterviewRow) : null;
}

export async function createInterview(userId: string, input: NewInterviewInput): Promise<Interview> {
  const { data, error } = await supabase
    .from('interviews')
    .insert({
      user_id: userId,
      application_id: input.applicationId,
      company: input.company,
      interview_date: input.interviewDate,
      round: input.round,
      outcome: input.outcome,
    })
    .select('*')
    .single();

  if (error) {
    logSupabaseError('logsRepo.createInterview', error);
    throw new UserFacingError('Could not save that interview. Check your connection and try again.');
  }

  return toInterview(data as InterviewRow);
}

export async function updateInterview(id: string, input: NewInterviewInput): Promise<Interview> {
  const { data, error } = await supabase
    .from('interviews')
    .update({
      application_id: input.applicationId,
      company: input.company,
      interview_date: input.interviewDate,
      round: input.round,
      outcome: input.outcome,
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error) {
    logSupabaseError('logsRepo.updateInterview', error);
    throw new UserFacingError('Could not save that interview. Check your connection and try again.');
  }

  return toInterview(data as InterviewRow);
}

export async function deleteInterview(id: string): Promise<void> {
  const { error } = await supabase.from('interviews').delete().eq('id', id);

  if (error) {
    logSupabaseError('logsRepo.deleteInterview', error);
    throw new UserFacingError('Could not delete that interview. Check your connection and try again.');
  }
}
