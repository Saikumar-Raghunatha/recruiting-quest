// Every Supabase call for the `profiles` table lives here (docs/07 §3). Screens never
// import this directly — they go through a context hook instead.

import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError } from '@/utils/userFacingError';

export const PROFILE_TARGET_ROLES = ['Data Analyst', 'Data Scientist', 'Product Analyst', 'Other'] as const;
export type ProfileDetails = { displayName: string; targetRole: typeof PROFILE_TARGET_ROLES[number] };

/** One row from `profiles` (docs/02 §4.2), converted to camelCase. */
export type Profile = {
  id: string;
  displayName: string | null;
  targetRole: ProfileDetails['targetRole'] | null;
  targetDate: string | null;
  weeklyHours: number | null;
  squadId: string | null;
  currentStage: number;
  xpTotal: number;
  level: number;
  dailyStreak: number;
  bestDailyStreak: number;
  weeklyStreak: number;
  bestWeeklyStreak: number;
  lastActiveDate: string | null;
  streakFrozenOn: string | null;
  aiEnabled: boolean;
  isBot: boolean;
  createdAt: string;
};

/** The raw shape Supabase returns: snake_case columns, exactly as in schema.sql. */
type ProfileRow = {
  id: string;
  display_name: string | null;
  target_role: Profile['targetRole'];
  target_date: string | null;
  weekly_hours: number | null;
  squad_id: string | null;
  current_stage: number;
  xp_total: number;
  level: number;
  daily_streak: number;
  best_daily_streak: number;
  weekly_streak: number;
  best_weekly_streak: number;
  last_active_date: string | null;
  streak_frozen_on?: string | null;
  ai_enabled: boolean;
  is_bot: boolean;
  created_at: string;
};

function toProfile(row: ProfileRow): Profile {
  return {
    id: row.id,
    displayName: row.display_name,
    targetRole: row.target_role,
    targetDate: row.target_date,
    weeklyHours: row.weekly_hours,
    squadId: row.squad_id,
    currentStage: row.current_stage,
    xpTotal: row.xp_total,
    level: row.level,
    dailyStreak: row.daily_streak,
    bestDailyStreak: row.best_daily_streak,
    weeklyStreak: row.weekly_streak,
    bestWeeklyStreak: row.best_weekly_streak,
    lastActiveDate: row.last_active_date,
    streakFrozenOn: row.streak_frozen_on ?? null,
    aiEnabled: row.ai_enabled,
    isBot: row.is_bot,
    createdAt: row.created_at,
  };
}

/**
 * Returns the signed-in user's profile row, or null when it doesn't exist yet —
 * that's the normal state right after sign-up, before Onboarding (Step 3) creates it.
 * Throws a friendly error on a real database/network failure; the caller shows it.
 */
export async function getMyProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();

  if (error) {
    logSupabaseError('profilesRepo.getMyProfile', error);
    throw new UserFacingError('Could not load your profile. Check your connection and try again.');
  }

  return data ? toProfile(data as ProfileRow) : null;
}

/** What Onboarding (docs/03 #4) collects before the "Start my quest" button can submit. */
export type NewProfileInput = {
  /** Must equal the signed-in user's auth id — the RLS insert policy requires it. */
  id: string;
  displayName: string;
  targetRole: NonNullable<Profile['targetRole']>;
  /** "YYYY-MM-DD", the phone's local day (src/utils/dates.ts), not a UTC timestamp. */
  targetDate: string;
  weeklyHours: number;
};

/**
 * Creates (or re-saves) the profile row right after onboarding. An upsert, not a plain
 * insert, so retrying "Start my quest" after a transient failure never fails on a
 * duplicate-key error for a row that was in fact already created. Every other column
 * (squad_id, XP, level, streaks...) keeps its schema default until later steps fill it in.
 */
export async function createProfile(input: NewProfileInput): Promise<Profile> {
  const { data, error } = await supabase
    .from('profiles')
    .upsert({
      id: input.id,
      display_name: input.displayName,
      target_role: input.targetRole,
      target_date: input.targetDate,
      weekly_hours: input.weeklyHours,
    })
    .select('*')
    .single();

  if (error) {
    logSupabaseError('profilesRepo.createProfile', error);
    throw new UserFacingError('Could not save your profile. Check your connection and try again.');
  }

  return toProfile(data as ProfileRow);
}

/**
 * Every profile in `squadId` — human and bot (docs/05 §6.1's reviewer rule excludes bots
 * itself; this returns everyone so the caller has `isBot` to filter on). RLS already lets
 * any squad member read every squadmate's profile.
 */
export async function listSquadMembers(squadId: string): Promise<Profile[]> {
  const members: Profile[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from('squad_members').select('profile:profiles!inner(*)')
      .eq('squad_id', squadId)
      .order('user_id')
      .range(offset, offset + pageSize - 1);

    if (error) {
      logSupabaseError('profilesRepo.listSquadMembers', error);
      throw new UserFacingError('Could not load your squad. Check your connection and try again.');
    }

    for (const { profile } of data as unknown as { profile: ProfileRow }[]) members.push(toProfile(profile));
    if (data.length < pageSize) return members;
  }
}

/**
 * Just the handful of profiles needed to show names in a list (e.g. the Encouragements
 * list's senders). RLS already limits reads to yourself and current squadmates — anyone
 * else's id is simply left out of the result rather than erroring.
 */
export async function listProfilesByIds(ids: string[]): Promise<Profile[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase.from('profiles').select('*').in('id', ids);

  if (error) {
    logSupabaseError('profilesRepo.listProfilesByIds', error);
    throw new UserFacingError('Could not load squad member names. Try again.');
  }

  return (data as ProfileRow[]).map(toProfile);
}

/**
 * Sets `profiles.current_stage` (docs/04 §2's stage unlock rule, and the Me tab's Dev
 * tools "Unlock all stages" button). Called by missionsRepo after it unlocks a stage's
 * base missions, so the two numbers never drift apart.
 */
export async function setCurrentStage(userId: string, stage: number): Promise<void> {
  const { error } = await supabase.from('profiles').update({ current_stage: stage }).eq('id', userId);

  if (error) {
    logSupabaseError('profilesRepo.setCurrentStage', error);
    throw new UserFacingError('Could not update your stage. Check your connection and try again.');
  }
}

/** Saves the user's AI personalization preference (docs/03 #14). */
export async function setAiPreference(userId: string, enabled: boolean): Promise<void> {
  const { error } = await supabase.from('profiles').update({ ai_enabled: enabled }).eq('id', userId);

  if (error) {
    logSupabaseError('profilesRepo.setAiPreference', error);
    throw new UserFacingError('Could not save your AI preference. Check your connection and try again.');
  }
}

/** Updates only the editable recruiting details on the current user's row. */
export async function updateProfileDetails(userId: string, { displayName, targetRole }: ProfileDetails): Promise<void> {
  const { error } = await supabase.from('profiles')
    .update({ display_name: displayName, target_role: targetRole })
    .eq('id', userId).select('id').single();

  if (error) {
    logSupabaseError('profilesRepo.updateProfileDetails', error);
    throw new UserFacingError('Could not save your profile. Check your connection and try again.');
  }
}
