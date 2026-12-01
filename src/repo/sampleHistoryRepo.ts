// Prepares the signed-in account's sample load and reset as atomic Supabase operations.

import { buildStreakHistory } from '@/game/streaks';
import { toLocalDateString } from '@/utils/dates';
import { getBadgeDef } from '@/game/catalog';
import { newBadges } from '@/game/badges';
import { buildVariantA, buildVariantB, replaySampleXp } from '@/game/sampleData';
import { levelFor, xpForMission } from '@/game/xp';
import { supabase } from '@/lib/supabase';
import { countMyReviews } from '@/repo/approvalsRepo';
import { listMyBadgeKeys } from '@/repo/badgesRepo';
import { listMyApplications, listMyCoffeeChats } from '@/repo/logsRepo';
import { baseMissionRows, listMyMissions } from '@/repo/missionsRepo';
import { getMyProfile } from '@/repo/profilesRepo';
import { getSquad } from '@/repo/squadsRepo';
import { getMyStreakDays, listMyXpEvents } from '@/repo/xpRepo';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError } from '@/utils/userFacingError';

const SAMPLE_LOADED = 'SAMPLE_LOADED';

export async function hasSampleHistory(userId: string, squadId: string): Promise<boolean> {
  const { data, error } = await supabase.from('xp_events').select('id')
    .eq('user_id', userId).eq('squad_id', squadId).eq('reason', SAMPLE_LOADED).maybeSingle();
  if (error) {
    logSupabaseError('sampleHistoryRepo.hasSampleHistory', error);
    throw new UserFacingError('Could not check your sample history. Check your connection and try again.');
  }
  return data !== null;
}

export async function loadSampleHistory(userId: string, squadId: string): Promise<boolean> {
  if (await hasSampleHistory(userId, squadId)) return false;
  const [profile, missions, ledger, applications, coffeeChats, earnedBadges, reviewsCompleted, streakDays] = await Promise.all([
    getMyProfile(userId), listMyMissions(userId, squadId), listMyXpEvents(userId, squadId),
    listMyApplications(userId, squadId), listMyCoffeeChats(userId, squadId), listMyBadgeKeys(userId, squadId), countMyReviews(userId, squadId), getMyStreakDays(squadId),
  ]);
  if (ledger.some(({ reason }) => reason === SAMPLE_LOADED)) return false;
  if (!profile) throw new UserFacingError('Join a squad before loading sample history.');
  const squad = await getSquad(squadId);
  if (!squad) throw new UserFacingError('Could not find your squad. Try again.');

  const today = new Date();
  const variant = squad.createdBy === userId ? 'A' : 'B';
  const sample = variant === 'A' ? buildVariantA(userId, today) : buildVariantB(userId, today);
  const baseMissions = new Map(missions.filter(({ source }) => source === 'base')
    .map((mission) => [mission.templateKey, mission]));
  const completions = sample.completions.filter(({ templateKey }) => {
    const mission = baseMissions.get(templateKey);
    if (!mission) throw new UserFacingError('Could not find your starting missions. Try again.');
    return mission.status !== 'completed';
  });

  const sampleXp = replaySampleXp({ ...sample, completions }, ledger, {
    activeDays: streakDays.active_days,
    frozenDays: streakDays.frozen_days,
  });
  const sampleActivity = [
    ...sample.applications, ...sample.coffeeChats, ...sample.interviews,
    ...completions.map(({ completedAt }) => ({ createdAt: completedAt })),
  ].map(({ createdAt }) => toLocalDateString(new Date(createdAt)));
  const counters = {
    ...buildStreakHistory([...streakDays.active_days, ...sampleActivity], streakDays.frozen_days, today),
    xpTotal: [...ledger, ...sampleXp].reduce((sum, { amount }) => sum + amount, 0),
  };
  const completed = (key: string) => baseMissions.get(key)?.status === 'completed';
  const badges = newBadges({
    totalApplications: applications.length + sample.applications.length,
    coffeeChats: coffeeChats.length + sample.coffeeChats.length,
    realInterviewApproved: completed('S4_REAL_INTERVIEW'),
    offerApproved: completed('S5_LOG_OUTCOME'),
    reviewsCompleted,
  }, counters, earnedBadges);

  const name = profile.displayName || 'A squadmate';
  const oldLevel = levelFor(ledger.reduce((total, { amount }) => total + amount, 0));
  const newLevel = levelFor(counters.xpTotal);
  const applicationsMission = baseMissions.get('S3_APPLICATIONS_10')!;
  const feed = sample.feedItems.flatMap<{ type: string; message: string; created_at: string }>(({ type, createdAt }) => {
    if (type === 'mission_completed' && applicationsMission.status !== 'completed') {
      return [{ type, message: `${name} completed ${applicationsMission.title}`, created_at: createdAt }];
    }
    if (type === 'badge_earned' && badges.includes('TEN_APPS_CLUB')) {
      const badge = getBadgeDef('TEN_APPS_CLUB')!;
      return [{ type, message: `${name} earned ${badge.icon} ${badge.name}`, created_at: createdAt }];
    }
    if (type === 'level_up' && newLevel > oldLevel) {
      return [{ type, message: `${name} reached Lv ${newLevel}`, created_at: createdAt }];
    }
    return [];
  });

  const { data, error } = await supabase.rpc('load_my_sample_history', {
    account_id: userId, target_squad: squadId,
    expected_event_count: ledger.length,
    variant,
    sample: {
      applications: sample.applications.map(({ company, role, jobUrl, tailoringNote, appliedOn, status, createdAt }) =>
        ({ company, role, job_url: jobUrl, tailoring_note: tailoringNote, applied_on: appliedOn, status, created_at: createdAt })),
      coffee_chats: sample.coffeeChats.map(({ company, personName, chatDate, notes, createdAt }) =>
        ({ company, person_name: personName, chat_date: chatDate, notes, created_at: createdAt })),
      interviews: sample.interviews.map(({ company, round, outcome, interviewDate, createdAt }) =>
        ({ company, round, outcome, interview_date: interviewDate, created_at: createdAt })),
      completions: completions.map(({ templateKey, completedAt, evidence }) => ({
        mission_id: baseMissions.get(templateKey)!.id,
        template_key: templateKey, completed_at: completedAt, amount: xpForMission(templateKey),
        type: evidence.type, url: evidence.url ?? null, note: evidence.note ?? null,
      })),
      xp_events: sampleXp.map(({ amount, reason, createdAt, templateKey }) => ({
        amount, reason, created_at: createdAt,
        mission_id: templateKey ? baseMissions.get(templateKey)!.id : null,
      })),
      streaks: {
        daily_streak: counters.dailyStreak, weekly_streak: counters.weeklyStreak,
        best_daily_streak: counters.bestDailyStreak, best_weekly_streak: counters.bestWeeklyStreak,
        last_active_date: counters.lastActiveDate,
      },
      badges,
      feed,
    },
  });
  if (error) {
    logSupabaseError('sampleHistoryRepo.loadSampleHistory', error);
    if (error.code === '40001') throw new UserFacingError('Your progress changed while loading. Try again.');
    throw new UserFacingError('Could not load sample history. Check your connection and try again.');
  }
  return data === true;
}

export async function resetMyProgress(userId: string, squadId: string): Promise<void> {
  const { error } = await supabase.rpc('reset_my_progress', {
    account_id: userId, target_squad: squadId,
    base_missions: baseMissionRows(userId, squadId),
  });
  if (error) {
    logSupabaseError('sampleHistoryRepo.resetMyProgress', error);
    throw new UserFacingError('Could not reset your progress. Check your connection and try again.');
  }
}
