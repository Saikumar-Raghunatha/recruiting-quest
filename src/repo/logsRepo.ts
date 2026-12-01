// Reads and writes application, coffee chat and interview logs.

import type { ApplicationSource } from '@/game/application';
import { validateCoffeeChat, type CoffeeChatFields, type CoffeeChatOrigin } from '@/game/coffeeChat';
import type { InterviewFormat, InterviewPrep, InterviewRound } from '@/game/interview';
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
  squadId: string | null,
): Promise<Row[]> {
  const rows: Row[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const query = supabase
      .from(table)
      .select('*')
      .eq('user_id', userId)
      .order(dateColumn, { ascending: false })
      .order('created_at', { ascending: false })
      .order('id')
      .range(offset, offset + pageSize - 1);
    if (squadId) query.contains('squad_ids', [squadId]);
    const { data, error } = await query;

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
  squadIds: string[];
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
  squad_ids?: string[];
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
    squadIds: row.squad_ids ?? [],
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
export async function listMyApplications(userId: string, squadId: string): Promise<Application[]> {
  return (await listLogRows<ApplicationRow>('my_applications', 'applied_on', userId, 'applications', squadId)).map(toApplication);
}

// Native notification reconciliation retains a single device alert for a multi-tagged log.
export async function listApplicationReminderEntries(userId: string): Promise<Application[]> {
  return (await listLogRows<ApplicationRow>('my_applications', 'applied_on', userId, 'applications', null)).map(toApplication);
}

export async function getApplication(id: string, squadId: string): Promise<Application | null> {
  const { data, error } = await supabase.from('my_applications').select('*').contains('squad_ids', [squadId]).eq('id', id).maybeSingle();

  if (error) {
    logSupabaseError('logsRepo.getApplication', error);
    throw new UserFacingError('Could not load that application. Check your connection and try again.');
  }

  return data ? toApplication(data as ApplicationRow) : null;
}

export async function saveApplication(id: string | null, input: ApplicationInput, allowDuplicate: boolean, squadId: string, taggedSquads: string[] | null) {
  const { data, error } = await supabase.rpc('save_my_application', {
    entry_id: id,
    details: {
      company: input.company.trim(), role: input.role.trim(), job_url: input.jobLink,
      tailoring_note: input.tailoringNote?.trim() || null,
      applied_on: input.appliedOn, status: input.status, source: input.source,
      contact: input.contact?.trim() || null, deadline: input.deadline,
      follow_up_at: input.followUpAt, follow_up_done: input.followUpDone,
    },
    allow_duplicate: allowDuplicate, selected_squad: squadId, tagged_squads: taggedSquads,
    local_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  });

  if (error) {
    if (error.code === '23505' && error.message === 'DUPLICATE_APPLICATION') throw new DuplicateApplicationError();
    logSupabaseError('logsRepo.saveApplication', error);
    throw new UserFacingError('Could not save that application. Check your connection and try again.');
  }
  const result = data as { application: ApplicationRow; milestone_xp: number; total: number; status_changed: boolean; counts_as_new: boolean; xp_by_squad: Record<string, number> };
  return { application: toApplication(result.application), milestoneXp: result.milestone_xp, total: result.total, statusChanged: result.status_changed, countsAsNew: result.counts_as_new, xpBySquad: result.xp_by_squad ?? {} };
}

export async function updateApplicationFollowUp(id: string, squadId: string, at: string | null, done: boolean): Promise<void> {
  const { error } = await supabase.from('applications').update({ follow_up_at: at, follow_up_done: done })
    .eq('id', id).contains('squad_ids', [squadId]).select('id').single();
  if (error) {
    logSupabaseError('logsRepo.updateApplicationFollowUp', error);
    throw new UserFacingError('Could not update this reminder. Check your connection and try again.');
  }
}

async function deleteLogEntry(id: string, squadId: string, kind: LogEntryKind): Promise<boolean> {
  const { data, error } = await supabase.rpc('delete_my_log_entry', {
    target_squad: squadId, entry: id, entry_kind: kind,
  });
  if (error) {
    logSupabaseError('logsRepo.deleteLogEntry', error);
    throw new UserFacingError('Could not delete that entry. Check your connection and try again.');
  }
  return data === true;
}

export const deleteApplication = (id: string, squadId: string) => deleteLogEntry(id, squadId, 'application');

/**
 * Dev tools "Add 15 test applications" (docs/08 Step 8, Me tab): inserts `count` `applied`
 * applications dated today, in one batch — the quickest way to get R1's "≥ 15 applications"
 * threshold without typing each one by hand. Only shown when EXPO_PUBLIC_DEV_TOOLS is true
 * (AGENTS.md §7).
 */
export async function createTestApplications(squadId: string, count: number): Promise<void> {
  const { error } = await supabase.rpc('create_my_test_applications', {
    target_squad: squadId, local_day: toLocalDateString(new Date()), entry_count: count,
  });
  if (error) {
    logSupabaseError('logsRepo.createTestApplications', error);
    throw new UserFacingError('Could not add test applications. Check your connection and try again.');
  }
}

/** One row from `coffee_chats` (docs/02 §4.7), converted to camelCase. */
export type CoffeeChat = {
  id: string;
  userId: string;
  squadIds: string[];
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
  squad_ids?: string[];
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
    squadIds: row.squad_ids ?? [],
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

export async function listMyCoffeeChats(userId: string, squadId: string): Promise<CoffeeChat[]> {
  return (await listLogRows<CoffeeChatRow>('coffee_chats', 'chat_date', userId, 'coffee chats', squadId)).map(toCoffeeChat);
}

export async function listCoffeeChatReminderEntries(userId: string): Promise<CoffeeChat[]> {
  return (await listLogRows<CoffeeChatRow>('coffee_chats', 'chat_date', userId, 'coffee chats', null)).map(toCoffeeChat);
}

export async function getCoffeeChat(id: string, squadId: string): Promise<CoffeeChat | null> {
  const { data, error } = await supabase.from('coffee_chats').select('*').contains('squad_ids', [squadId]).eq('id', id).maybeSingle();

  if (error) {
    logSupabaseError('logsRepo.getCoffeeChat', error);
    throw new UserFacingError('Could not load that coffee chat. Check your connection and try again.');
  }

  return data ? toCoffeeChat(data as CoffeeChatRow) : null;
}

export async function saveCoffeeChat(id: string | null, input: CoffeeChatFields, allowDuplicate: boolean, squadId: string, taggedSquads: string[] | null) {
  const { data, error } = await supabase.rpc('save_my_coffee_chat', {
    entry_id: id, details: coffeeChatColumns(input), allow_duplicate: allowDuplicate,
    selected_squad: squadId, tagged_squads: taggedSquads,
    local_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  });
  if (error) {
    logSupabaseError('logsRepo.saveCoffeeChat', error);
    throw new UserFacingError('Could not save that coffee chat. Check your connection and try again.');
  }
  if (data.duplicate) throw new DuplicateCoffeeChatError(data.duplicate);
  return { coffeeChat: toCoffeeChat(data.coffee_chat as CoffeeChatRow), countsAsNew: Boolean(data.counts_as_new), xpBySquad: (data.xp_by_squad ?? {}) as Record<string, number> };
}

export async function mergeLogEntries(kind: 'coffee_chat' | 'application', keepId: string, removeIds: string[], keepChatReminder: boolean, squadId: string) {
  const { data, error } = await supabase.rpc('merge_my_log_entries', {
    entry_kind: kind, keep_id: keepId, remove_ids: removeIds, keep_chat_reminder: keepChatReminder, target_squad: squadId,
  });
  if (error) {
    logSupabaseError('logsRepo.mergeLogEntries', error);
    throw new UserFacingError('Could not merge these entries. Reopen duplicate review and try again.');
  }
  return kind === 'coffee_chat'
    ? { kind, entry: toCoffeeChat(data as CoffeeChatRow) } as const
    : { kind, entry: toApplication(data as ApplicationRow) } as const;
}

export async function markCoffeeChatThankYouSent(userId: string, squadId: string, id: string): Promise<void> {
  const { error } = await supabase.from('coffee_chats').update({ thank_you_sent: true })
    .eq('id', id).eq('user_id', userId).contains('squad_ids', [squadId]).select('id').single();
  if (error) {
    logSupabaseError('logsRepo.markCoffeeChatThankYouSent', error);
    throw new UserFacingError('Could not mark the thank-you as sent. Try again.');
  }
}

export const deleteCoffeeChat = (id: string, squadId: string) => deleteLogEntry(id, squadId, 'coffee_chat');

export type InterviewOutcome = 'pending' | 'passed' | 'failed';

export type InterviewNotes = {
  format?: InterviewFormat;
  interviewers?: string;
  questions?: [string, string, string];
  struggled?: string;
  story?: string;
  differently?: string;
  confidence?: number;
  thankYouSent?: boolean;
  nextSteps?: string;
  evidenceLink?: string;
};

export type NewInterviewInput = {
  applicationId: string | null;
  company: string;
  role: string;
  interviewDate: string;
  interviewTime: string | null;
  round: InterviewRound;
  outcome: InterviewOutcome;
  prep: InterviewPrep | null;
  reminderAt: string | null;
  notes: InterviewNotes;
};

/** The owner's real-interview log, converted to camelCase. */
export type Interview = NewInterviewInput & {
  id: string;
  userId: string;
  squadIds: string[];
  createdAt: string;
};

type InterviewRow = {
  id: string;
  user_id: string;
  squad_ids: string[];
  application_id: string | null;
  company: string;
  role: string | null;
  interview_date: string;
  interview_time: string | null;
  round: InterviewRound;
  outcome: InterviewOutcome;
  prep: InterviewPrep | null;
  reminder_at: string | null;
  notes: InterviewNotes;
  created_at: string;
};

function toInterview(row: InterviewRow): Interview {
  return {
    id: row.id,
    userId: row.user_id,
    squadIds: row.squad_ids,
    applicationId: row.application_id,
    company: row.company,
    role: row.role ?? '',
    interviewDate: row.interview_date,
    interviewTime: row.interview_time?.slice(0, 5) ?? null,
    round: row.round,
    outcome: row.outcome,
    prep: row.prep,
    reminderAt: row.reminder_at,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

function interviewPayload(input: NewInterviewInput) {
  return {
    application_id: input.applicationId,
    company: input.company,
    role: input.role,
    interview_date: input.interviewDate,
    interview_time: input.interviewTime,
    round: input.round,
    outcome: input.outcome,
    prep: input.prep,
    reminder_at: input.reminderAt,
    notes: input.notes,
  };
}

export async function listMyInterviews(userId: string, squadId: string | null): Promise<Interview[]> {
  return (await listLogRows<InterviewRow>('interviews', 'interview_date', userId, 'interviews', squadId)).map(toInterview);
}

export async function getInterview(id: string, squadId: string): Promise<Interview | null> {
  const { data, error } = await supabase.from('interviews').select('*').contains('squad_ids', [squadId]).eq('id', id).maybeSingle();

  if (error) {
    logSupabaseError('logsRepo.getInterview', error);
    throw new UserFacingError('Could not load that interview. Check your connection and try again.');
  }

  return data ? toInterview(data as InterviewRow) : null;
}

export async function createInterview(squadId: string, input: NewInterviewInput) {
  const { data, error } = await supabase.rpc('create_my_interview', {
    target_squad: squadId,
    local_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    details: interviewPayload(input),
  });

  if (error) {
    logSupabaseError('logsRepo.createInterview', error);
    throw new UserFacingError('Could not save that interview. Check your connection and try again.');
  }
  return { interview: toInterview(data.interview as InterviewRow), xp: data.xp as number };
}

export async function updateInterview(id: string, squadId: string, input: NewInterviewInput): Promise<Interview> {
  const { data, error } = await supabase
    .from('interviews')
    .update(interviewPayload(input))
    .eq('id', id).contains('squad_ids', [squadId])
    .select('*')
    .single();

  if (error) {
    logSupabaseError('logsRepo.updateInterview', error);
    throw new UserFacingError('Could not save that interview. Check your connection and try again.');
  }

  return toInterview(data as InterviewRow);
}

export const deleteInterview = (id: string, squadId: string) => deleteLogEntry(id, squadId, 'interview');
