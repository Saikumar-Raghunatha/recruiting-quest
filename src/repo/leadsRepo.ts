// Every Supabase call for `squad_leads`, `lead_interests` and `lead_referrals` lives here
// (docs/07 §3, docs/02 §4.15). Screens never import this directly — they go through
// useLeads().

import { supabase } from '@/lib/supabase';
import { getMyProfile } from '@/repo/profilesRepo';
import { postActivityFeedItem } from '@/repo/xpRepo';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError } from '@/utils/userFacingError';

/** One row from `squad_leads` (docs/02 §4.15), converted to camelCase. Never a deleted row. */
export type SquadLead = {
  id: string;
  squadId: string;
  posterId: string;
  company: string;
  role: string;
  jobUrl: string | null;
  note: string | null;
  canRefer: boolean;
  createdAt: string;
};

type SquadLeadRow = {
  id: string;
  squad_id: string;
  poster_id: string;
  company: string;
  role: string;
  job_url: string | null;
  note: string | null;
  can_refer: boolean;
  created_at: string;
};

function toSquadLead(row: SquadLeadRow): SquadLead {
  return {
    id: row.id,
    squadId: row.squad_id,
    posterId: row.poster_id,
    company: row.company,
    role: row.role,
    jobUrl: row.job_url,
    note: row.note,
    canRefer: row.can_refer,
    createdAt: row.created_at,
  };
}

/** There's no other way for Postgres to know the phone's local day (same as other RPCs). */
function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export type NewLeadInput = {
  company: string;
  role: string;
  jobUrl: string | null;
  note: string | null;
  canRefer: boolean;
};

/** Shares a lead with the active squad; validate with game/leads.ts's `validateLeadInput` first. */
export async function shareLead(squadId: string, posterId: string, input: NewLeadInput): Promise<SquadLead> {
  const { data, error } = await supabase
    .from('squad_leads')
    .insert({
      squad_id: squadId,
      poster_id: posterId,
      company: input.company.trim(),
      role: input.role.trim(),
      job_url: input.jobUrl?.trim() || null,
      note: input.note?.trim() || null,
      can_refer: input.canRefer,
    })
    .select('*')
    .single();

  if (error) {
    logSupabaseError('leadsRepo.shareLead', error);
    throw new UserFacingError('Could not share that lead. Check your connection and try again.');
  }

  const lead = toSquadLead(data as SquadLeadRow);
  const posterName = (await getMyProfile(posterId).catch(() => null))?.displayName?.trim() || 'A squadmate';
  await postActivityFeedItem(squadId, posterId, 'lead_shared', `${posterName} shared a lead: ${lead.company} — ${lead.role}`);

  return lead;
}

/** Soft-deletes the caller's own lead (RLS restricts this to the poster). */
export async function deleteLead(leadId: string): Promise<void> {
  const { error } = await supabase.from('squad_leads').update({ deleted_at: new Date().toISOString() }).eq('id', leadId);

  if (error) {
    logSupabaseError('leadsRepo.deleteLead', error);
    throw new UserFacingError('Could not delete that lead. Check your connection and try again.');
  }
}

const LEAD_LIMIT = 100;

/** The active squad's non-deleted leads, newest first. The Squad tab filters by age (30 days) itself. */
export async function listSquadLeads(squadId: string): Promise<SquadLead[]> {
  const { data, error } = await supabase
    .from('squad_leads')
    .select('*')
    .eq('squad_id', squadId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(LEAD_LIMIT);

  if (error) {
    logSupabaseError('leadsRepo.listSquadLeads', error);
    throw new UserFacingError('Could not load squad leads. Check your connection and try again.');
  }

  return (data as SquadLeadRow[]).map(toSquadLead);
}

/** One lead by id — used for the referral banner (it needs the company name of a referral
 * that just arrived, without re-fetching the whole squad's lead list). */
export async function getLead(leadId: string): Promise<SquadLead | null> {
  const { data, error } = await supabase.from('squad_leads').select('*').eq('id', leadId).maybeSingle();

  if (error) {
    logSupabaseError('leadsRepo.getLead', error);
    throw new UserFacingError('Could not load that lead. Check your connection and try again.');
  }

  return data ? toSquadLead(data as SquadLeadRow) : null;
}

export type LeadInterest = { leadId: string; memberId: string; createdAt: string };

/** Every interest row for these leads — used for both the aggregate count and (on the
 * poster's own lead) the list of interested members. */
export async function listLeadInterests(leadIds: string[]): Promise<LeadInterest[]> {
  if (leadIds.length === 0) return [];
  const { data, error } = await supabase
    .from('lead_interests')
    .select('lead_id, member_id, created_at')
    .in('lead_id', leadIds);

  if (error) {
    logSupabaseError('leadsRepo.listLeadInterests', error);
    throw new UserFacingError('Could not load lead interest. Check your connection and try again.');
  }

  return (data as { lead_id: string; member_id: string; created_at: string }[])
    .map(({ lead_id, member_id, created_at }) => ({ leadId: lead_id, memberId: member_id, createdAt: created_at }));
}

/** Toggles the caller's own "I'm interested" row on a lead. */
export async function setInterested(leadId: string, memberId: string, interested: boolean): Promise<void> {
  if (interested) {
    const { error } = await supabase.from('lead_interests').insert({ lead_id: leadId, member_id: memberId });
    // A duplicate insert (already interested) is a harmless no-op, not a real error.
    if (error && error.code !== '23505') {
      logSupabaseError('leadsRepo.setInterested (insert)', error);
      throw new UserFacingError('Could not save your interest. Check your connection and try again.');
    }
  } else {
    const { error } = await supabase.from('lead_interests').delete().eq('lead_id', leadId).eq('member_id', memberId);
    if (error) {
      logSupabaseError('leadsRepo.setInterested (delete)', error);
      throw new UserFacingError('Could not update your interest. Check your connection and try again.');
    }
  }
}

/** One row from `lead_referrals` (docs/02 §4.15), converted to camelCase. */
export type LeadReferral = { id: string; leadId: string; memberId: string; posterId: string; createdAt: string };

type LeadReferralRow = { id: string; lead_id: string; member_id: string; poster_id: string; created_at: string };

function toLeadReferral(row: LeadReferralRow): LeadReferral {
  return { id: row.id, leadId: row.lead_id, memberId: row.member_id, posterId: row.poster_id, createdAt: row.created_at };
}

/** Every referral marked on these leads — the poster's own view of who's already been referred. */
export async function listLeadReferrals(leadIds: string[]): Promise<LeadReferral[]> {
  if (leadIds.length === 0) return [];
  const { data, error } = await supabase.from('lead_referrals').select('*').in('lead_id', leadIds);

  if (error) {
    logSupabaseError('leadsRepo.listLeadReferrals', error);
    throw new UserFacingError('Could not load referrals. Check your connection and try again.');
  }

  return (data as LeadReferralRow[]).map(toLeadReferral);
}

/** Every referral `userId` has received, across every squad — Stats' "Referrals received"
 * tile and GameContext's REC_GET_REFERRALS auto-complete check. */
export async function listMyReceivedReferrals(userId: string): Promise<LeadReferral[]> {
  const { data, error } = await supabase.from('lead_referrals').select('*').eq('member_id', userId);

  if (error) {
    logSupabaseError('leadsRepo.listMyReceivedReferrals', error);
    throw new UserFacingError('Could not load your referrals. Check your connection and try again.');
  }

  return (data as LeadReferralRow[]).map(toLeadReferral);
}

/** mark_referral()'s named exceptions (supabase/migrations/20261201_shared_job_leads.sql). */
const MARK_REFERRAL_ERRORS: Record<string, string> = {
  LEAD_NOT_FOUND: 'That lead is no longer available.',
  NOT_LEAD_POSTER: 'Only the person who shared this lead can mark a referral.',
  LEAD_CANNOT_REFER: 'Turn on "I can refer for this role" before marking a referral.',
  CANNOT_REFER_SELF: "You can't refer yourself.",
  NOT_IN_SQUAD: "You're not in this squad anymore.",
  MEMBER_NOT_IN_SQUAD: 'That squadmate is no longer in this squad.',
};

/** Marks a referral on the caller's own lead for `memberId`; every rule is re-checked
 * server-side by mark_referral() (poster-only, can_refer, not-self, squad membership). */
export async function markReferralSent(leadId: string, memberId: string): Promise<LeadReferral> {
  const { data, error } = await supabase.rpc('mark_referral', {
    target_lead: leadId, member: memberId, local_zone: localTimeZone(),
  });

  if (error) {
    if (error.message in MARK_REFERRAL_ERRORS) throw new UserFacingError(MARK_REFERRAL_ERRORS[error.message]);
    logSupabaseError('leadsRepo.markReferralSent', error);
    throw new UserFacingError('Could not mark that referral. Check your connection and try again.');
  }

  return toLeadReferral(data as LeadReferralRow);
}
