// Every Supabase call for the `profiles` table lives here (docs/07 §3). Screens never
// import this directly — they go through a context hook instead.

import { buildStreakHistory } from '@/game/streaks';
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

const profileColumns = 'id, display_name, target_role, target_date, weekly_hours, squad_id, ai_enabled, is_bot, created_at';
const progressColumns = 'current_stage, xp_total, level, daily_streak, best_daily_streak, weekly_streak, best_weekly_streak, last_active_date, streak_frozen_on';
type ProgressRow = Pick<ProfileRow,
  'current_stage' | 'xp_total' | 'level' | 'daily_streak' | 'best_daily_streak' | 'weekly_streak' |
  'best_weekly_streak' | 'last_active_date' | 'streak_frozen_on'>;

function toProfile(row: Omit<ProfileRow, keyof ProgressRow>): Profile {
  return {
    id: row.id,
    displayName: row.display_name,
    targetRole: row.target_role,
    targetDate: row.target_date,
    weeklyHours: row.weekly_hours,
    squadId: row.squad_id,
    currentStage: 1,
    xpTotal: 0,
    level: 1,
    dailyStreak: 0,
    bestDailyStreak: 0,
    weeklyStreak: 0,
    bestWeeklyStreak: 0,
    lastActiveDate: null,
    streakFrozenOn: null,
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
  const { data, error } = await supabase.from('profiles').select(profileColumns).eq('id', userId).maybeSingle();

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
    .select(profileColumns)
    .single();

  if (error) {
    logSupabaseError('profilesRepo.createProfile', error);
    throw new UserFacingError('Could not save your profile. Check your connection and try again.');
  }

  return toProfile(data as ProfileRow);
}

/** Reads one membership's counters alongside the account's identity. */
export async function getMembershipProfile(profile: Profile, squadId: string): Promise<Profile> {
  const { data, error } = await supabase.from('membership_progress').select(progressColumns)
    .eq('user_id', profile.id).eq('squad_id', squadId).is('archived_at', null).single();
  if (error) {
    logSupabaseError('profilesRepo.getMembershipProfile', error);
    throw new UserFacingError('Could not load your squad progress. Check your connection and try again.');
  }
  return {
    ...profile, squadId,
    currentStage: data.current_stage, xpTotal: data.xp_total, level: data.level,
    dailyStreak: data.daily_streak, weeklyStreak: data.weekly_streak,
    bestDailyStreak: data.best_daily_streak, bestWeeklyStreak: data.best_weekly_streak,
    lastActiveDate: data.last_active_date, streakFrozenOn: data.streak_frozen_on,
  };
}

export type SquadMember = Pick<Profile,
  'id' | 'displayName' | 'isBot' | 'aiEnabled' | 'level' | 'dailyStreak' | 'weeklyStreak' | 'lastActiveDate' | 'streakFrozenOn'>;

/** The requested squad's public roster excludes legacy and private log progress. */
export async function listSquadMembers(squadId: string): Promise<SquadMember[]> {
  const members: SquadMember[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.rpc('list_membership_roster', {
      target_squad: squadId, local_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    }).range(offset, offset + pageSize - 1);

    if (error) {
      logSupabaseError('profilesRepo.listSquadMembers', error);
      throw new UserFacingError('Could not load your squad. Check your connection and try again.');
    }

    for (const row of data) {
      const streak = buildStreakHistory(row.active_days, row.frozen_days);
      members.push({ id: row.id, displayName: row.display_name, isBot: row.is_bot, aiEnabled: row.ai_enabled, level: row.level, ...streak });
    }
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
  const { data, error } = await supabase.from('profiles').select(profileColumns).in('id', ids);

  if (error) {
    logSupabaseError('profilesRepo.listProfilesByIds', error);
    throw new UserFacingError('Could not load squad member names. Try again.');
  }

  return (data as ProfileRow[]).map(toProfile);
}

/** Advances the selected membership after its base missions unlock. */
export async function setCurrentStage(userId: string, squadId: string, stage: number): Promise<boolean> {
  const { data, error } = await supabase.from('membership_progress').update({ current_stage: stage })
    .eq('user_id', userId).eq('squad_id', squadId).lt('current_stage', stage).select('user_id');

  if (error) {
    logSupabaseError('profilesRepo.setCurrentStage', error);
    throw new UserFacingError('Could not update your stage. Check your connection and try again.');
  }
  return data.length > 0;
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
