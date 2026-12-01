// Shared job leads: pure rules for lead input and the REC_GET_REFERRALS referral-counting
// rule (docs/04 §4) — no React, Supabase, or AI (docs/07 §3).

export const REFERRAL_MISSION_TEMPLATE = 'REC_GET_REFERRALS';
/** "Get 2 referrals" (docs/04 §4) — independent of the mission's own target_count (1, for
 * the existing single-approval flow); this is the Shared Job Leads counting target. */
export const REFERRAL_TARGET = 2;

/**
 * How many of `referralCreatedAts` count toward the REC_GET_REFERRALS mission created at
 * `missionCreatedAt`: only referrals received at/after the mission itself (docs/04 §2's
 * "recommended missions count only entries created after the mission was created" rule).
 */
export function qualifyingReferralCount(missionCreatedAt: string, referralCreatedAts: string[]): number {
  return referralCreatedAts.filter((createdAt) => createdAt >= missionCreatedAt).length;
}

/** True once `qualifyingReferralCount(...)` has reached REFERRAL_TARGET. */
export function referralMissionReached(missionCreatedAt: string, referralCreatedAts: string[]): boolean {
  return qualifyingReferralCount(missionCreatedAt, referralCreatedAts) >= REFERRAL_TARGET;
}

export type NewLeadInput = {
  company: string;
  role: string;
  jobUrl: string | null;
  note: string | null;
  canRefer: boolean;
};

export type LeadValidation = { ok: true } | { ok: false; message: string };

const NOTE_MAX_LENGTH = 200;

/** Company and role are required; a job link, if given, must be https; a note is capped at 200 characters. */
export function validateLeadInput(input: NewLeadInput): LeadValidation {
  if (!input.company.trim()) return { ok: false, message: 'Add the company.' };
  if (!input.role.trim()) return { ok: false, message: 'Add the role.' };
  if (input.jobUrl && !input.jobUrl.trim().startsWith('https://')) {
    return { ok: false, message: 'The job link must start with https://.' };
  }
  if (input.note && input.note.trim().length > NOTE_MAX_LENGTH) {
    return { ok: false, message: `Keep the note to ${NOTE_MAX_LENGTH} characters or fewer.` };
  }
  return { ok: true };
}

/** Leads older than this many days are hidden by default (docs/03 Squad tab). */
export const LEAD_MAX_AGE_DAYS = 30;

/** True if `createdAt` (ISO) is within the last LEAD_MAX_AGE_DAYS of `now`. */
export function isLeadVisibleByAge(createdAt: string, now: Date = new Date()): boolean {
  const ageMs = now.getTime() - new Date(createdAt).getTime();
  return ageMs <= LEAD_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
}
