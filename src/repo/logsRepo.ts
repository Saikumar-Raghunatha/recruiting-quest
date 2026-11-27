// Every Supabase call for `applications`, `coffee_chats` and `interviews` lives here
// (docs/07 §3, docs/02 §4.6–4.8). Own rows only — RLS lets a user read squadmates' rows too,
// but nothing here needs that yet (Squad tab, Step 10, will add its own read-only calls).

import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';
import { toLocalDateString } from '@/utils/dates';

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
    appliedOn: row.applied_on,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export type NewApplicationInput = {
  company: string;
  role: string;
  jobUrl: string | null;
  appliedOn: string;
  status: ApplicationStatus;
};

/** Newest first, by the date the user applied (not when the row was logged). */
export async function listMyApplications(userId: string): Promise<Application[]> {
  const { data, error } = await supabase
    .from('applications')
    .select('*')
    .eq('user_id', userId)
    .order('applied_on', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    logSupabaseError('logsRepo.listMyApplications', error);
    throw new Error('Could not load your applications. Check your connection and try again.');
  }

  return (data as ApplicationRow[]).map(toApplication);
}

export async function getApplication(id: string): Promise<Application | null> {
  const { data, error } = await supabase.from('applications').select('*').eq('id', id).maybeSingle();

  if (error) {
    logSupabaseError('logsRepo.getApplication', error);
    throw new Error('Could not load that application. Check your connection and try again.');
  }

  return data ? toApplication(data as ApplicationRow) : null;
}

export async function createApplication(userId: string, input: NewApplicationInput): Promise<Application> {
  const { data, error } = await supabase
    .from('applications')
    .insert({
      user_id: userId,
      company: input.company,
      role: input.role,
      job_url: input.jobUrl,
      applied_on: input.appliedOn,
      status: input.status,
    })
    .select('*')
    .single();

  if (error) {
    logSupabaseError('logsRepo.createApplication', error);
    throw new Error('Could not save that application. Check your connection and try again.');
  }

  return toApplication(data as ApplicationRow);
}

export async function updateApplication(id: string, input: NewApplicationInput): Promise<Application> {
  const { data, error } = await supabase
    .from('applications')
    .update({
      company: input.company,
      role: input.role,
      job_url: input.jobUrl,
      applied_on: input.appliedOn,
      status: input.status,
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error) {
    logSupabaseError('logsRepo.updateApplication', error);
    throw new Error('Could not save that application. Check your connection and try again.');
  }

  return toApplication(data as ApplicationRow);
}

export async function deleteApplication(id: string): Promise<void> {
  const { error } = await supabase.from('applications').delete().eq('id', id);

  if (error) {
    logSupabaseError('logsRepo.deleteApplication', error);
    throw new Error('Could not delete that application. Check your connection and try again.');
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
    throw new Error('Could not add test applications. Check your connection and try again.');
  }
}

/** One row from `coffee_chats` (docs/02 §4.7), converted to camelCase. */
export type CoffeeChat = {
  id: string;
  userId: string;
  personName: string;
  company: string;
  chatDate: string;
  notes: string | null;
  createdAt: string;
};

type CoffeeChatRow = {
  id: string;
  user_id: string;
  person_name: string;
  company: string;
  chat_date: string;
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
    notes: row.notes,
    createdAt: row.created_at,
  };
}

export type NewCoffeeChatInput = {
  personName: string;
  company: string;
  chatDate: string;
  notes: string | null;
};

export async function listMyCoffeeChats(userId: string): Promise<CoffeeChat[]> {
  const { data, error } = await supabase
    .from('coffee_chats')
    .select('*')
    .eq('user_id', userId)
    .order('chat_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    logSupabaseError('logsRepo.listMyCoffeeChats', error);
    throw new Error('Could not load your coffee chats. Check your connection and try again.');
  }

  return (data as CoffeeChatRow[]).map(toCoffeeChat);
}

export async function getCoffeeChat(id: string): Promise<CoffeeChat | null> {
  const { data, error } = await supabase.from('coffee_chats').select('*').eq('id', id).maybeSingle();

  if (error) {
    logSupabaseError('logsRepo.getCoffeeChat', error);
    throw new Error('Could not load that coffee chat. Check your connection and try again.');
  }

  return data ? toCoffeeChat(data as CoffeeChatRow) : null;
}

export async function createCoffeeChat(userId: string, input: NewCoffeeChatInput): Promise<CoffeeChat> {
  const { data, error } = await supabase
    .from('coffee_chats')
    .insert({
      user_id: userId,
      person_name: input.personName,
      company: input.company,
      chat_date: input.chatDate,
      notes: input.notes,
    })
    .select('*')
    .single();

  if (error) {
    logSupabaseError('logsRepo.createCoffeeChat', error);
    throw new Error('Could not save that coffee chat. Check your connection and try again.');
  }

  return toCoffeeChat(data as CoffeeChatRow);
}

export async function updateCoffeeChat(id: string, input: NewCoffeeChatInput): Promise<CoffeeChat> {
  const { data, error } = await supabase
    .from('coffee_chats')
    .update({
      person_name: input.personName,
      company: input.company,
      chat_date: input.chatDate,
      notes: input.notes,
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error) {
    logSupabaseError('logsRepo.updateCoffeeChat', error);
    throw new Error('Could not save that coffee chat. Check your connection and try again.');
  }

  return toCoffeeChat(data as CoffeeChatRow);
}

export async function deleteCoffeeChat(id: string): Promise<void> {
  const { error } = await supabase.from('coffee_chats').delete().eq('id', id);

  if (error) {
    logSupabaseError('logsRepo.deleteCoffeeChat', error);
    throw new Error('Could not delete that coffee chat. Check your connection and try again.');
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
  const { data, error } = await supabase
    .from('interviews')
    .select('*')
    .eq('user_id', userId)
    .order('interview_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    logSupabaseError('logsRepo.listMyInterviews', error);
    throw new Error('Could not load your interviews. Check your connection and try again.');
  }

  return (data as InterviewRow[]).map(toInterview);
}

export async function getInterview(id: string): Promise<Interview | null> {
  const { data, error } = await supabase.from('interviews').select('*').eq('id', id).maybeSingle();

  if (error) {
    logSupabaseError('logsRepo.getInterview', error);
    throw new Error('Could not load that interview. Check your connection and try again.');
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
    throw new Error('Could not save that interview. Check your connection and try again.');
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
    throw new Error('Could not save that interview. Check your connection and try again.');
  }

  return toInterview(data as InterviewRow);
}

export async function deleteInterview(id: string): Promise<void> {
  const { error } = await supabase.from('interviews').delete().eq('id', id);

  if (error) {
    logSupabaseError('logsRepo.deleteInterview', error);
    throw new Error('Could not delete that interview. Check your connection and try again.');
  }
}
