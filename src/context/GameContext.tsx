// The signed-in user's profile and missions, loaded once here instead of by every screen
// (docs/07 §3: screens use context hooks, never repo/ directly). Journey, Mission detail
// and Me all read from this instead of calling profilesRepo/missionsRepo themselves.
//
// processEvent() is the one function that runs docs/05 §8's order of operations (steps
// 1–7; step 8, the recommendation engine, is Step 8's job — see the hook marked below) and
// sets `rewardPayload`, which the global <RewardOverlay/> (rendered once in app/_layout.tsx)
// reads and shows.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { getProvider } from '@/ai';
import { AIRequestError } from '@/ai/openaiCompatible';
import { useAuth } from '@/context/AuthContext';
import { getBadgeDef, type BadgeDef } from '@/game/catalog';
import { recommend, refreshReasons } from '@/game/engine';
import { newBadges } from '@/game/badges';
import type { LogProgress } from '@/game/missionProgress';
import { stageUnlockCelebration, type LogUnlockStage, type StageUnlockCounts } from '@/game/stageUnlocks';
import { buildUserStats, type UserStats } from '@/game/stats';
import { toLocalDateString } from '@/utils/dates';
import {
  levelFor,
  perEntryXp,
  PER_ENTRY_REASON,
  progressWithinLevel,
  reviewXp,
  REVIEW_REASON,
  xpForMission,
  type PerEntryKind,
} from '@/game/xp';
import { awardBadge, listMyBadgeKeys } from '@/repo/badgesRepo';
import {
  countMyReviews,
  createRequest as createApprovalRequestRepo,
  type ConfirmationRequest,
} from '@/repo/approvalsRepo';
import { listMyApplications, listMyCoffeeChats, listMyInterviews } from '@/repo/logsRepo';
import {
  completeApprovalMission as completeApprovalMissionRepo,
  completeLinkMission as completeLinkMissionRepo,
  createRecommendedMissions,
  devUnlockAllStages as devUnlockAllStagesRepo,
  getLogCountProgress as getLogCountProgressRepo,
  getMissionById as getMissionByIdRepo,
  getSavedResumeUrl,
  listMyMissions,
  recomputeLogCountMissions as recomputeLogCountMissionsRepo,
  reconcileLogStageUnlocks,
  saveMissionAiCopy,
  updateMissionReasons,
  type UserMission,
} from '@/repo/missionsRepo';
import { getMyProfile, setAiPreference, updateProfileDetails, type ProfileDetails, type Profile } from '@/repo/profilesRepo';
import {
  hasSampleHistory as hasSampleHistoryRepo,
  loadSampleHistory as loadSampleHistoryRepo,
  resetMyProgress as resetMyProgressRepo,
} from '@/repo/sampleHistoryRepo';
import { claimWeeklyRaid, listMySquads } from '@/repo/squadsRepo';
import {
  awardMissionXp,
  countTodayXpEventsWithReason,
  insertXpEvent,
  postActivityFeedItem,
  sumTodayPerEntryXp,
  getMyStreak,
  syncMyStreak,
  useMyStreakFreeze,
  syncMyXp,
} from '@/repo/xpRepo';
import { UserFacingError, userFacingMessage } from '@/utils/userFacingError';

/** One thing that just happened and might be worth XP (docs/05 §8, "write the row(s)"). */
export type XpSource =
  | { kind: 'mission'; mission: UserMission }
  | { kind: 'log_entry'; entryKind: Exclude<PerEntryKind, 'rejection'> }
  | { kind: 'log_entry'; entryKind: 'rejection'; applicationId: string }
  /** Reviewing a request, approve or reject (docs/05 §2) — awarded on the reviewer's own
   * phone, right after they submit their decision (Review modal). */
  | { kind: 'review'; requestId: string };

/** Everything earned by one `processEvent` call, shown together in the reward overlay. */
export type RewardPayload = {
  xpAwarded: number;
  leveledUp: boolean;
  newLevel: number;
  newLevelTitle: string;
  badges: BadgeDef[];
};

type GameContextValue = {
  profile: Profile | null;
  canUseStreakFreeze: boolean;
  applyStreakFreeze: () => Promise<void>;
  missions: UserMission[];
  stageUnlockCounts: StageUnlockCounts | null;
  stageUnlockNotice: string | null;
  takeStageUnlockNotice: () => string | null;
  aiEnabled: boolean;
  aiKeyRejected: boolean;
  setAiEnabled: (enabled: boolean) => Promise<void>;
  saveProfileDetails: (details: ProfileDetails) => Promise<void>;
  /** True only while the very first load is in flight. */
  isLoading: boolean;
  error: string | null;
  refreshProfile: () => Promise<void>;
  refreshMissions: () => Promise<void>;
  refresh: () => Promise<void>;
  hasSampleHistory: () => Promise<boolean>;
  loadSampleHistory: () => Promise<boolean>;
  resetMyProgress: () => Promise<void>;
  /** Validates nothing itself — the caller checks the link first (src/game/links.ts). */
  completeLinkMission: (mission: UserMission, url: string) => Promise<void>;
  /** Re-checks log_count missions against the latest log entries; call after any log change.
   * Returns the missions that were just auto-completed (empty most of the time). */
  recomputeLogCountMissions: (missionId?: string) => Promise<UserMission[]>;
  /** The current entry and tailoring counts for a log_count mission (docs/03 #11). */
  getLogCountProgress: (mission: UserMission) => Promise<LogProgress>;
  /** Dev tools "Unlock all stages" (Me tab, docs/08 Step 4). */
  unlockAllStages: () => Promise<void>;
  /** Runs docs/05 §8 for one event. A native modal can present the reward itself. */
  processEvent: (sources: XpSource[], raidSquadId?: string, onReward?: (reward: RewardPayload) => void) => Promise<number | undefined>;
  /** The mission engine trigger (docs/04 §5): builds fresh stats, runs `recommend()`
   * (docs/04 §4), and saves any new recommended missions. Safe to call anytime; a no-op
   * if nothing new qualifies. Called automatically inside `processEvent`, after any log
   * edit/delete, and on app foreground — exposed here for those call sites. */
  runRecommendationEngine: () => Promise<void>;
  /** Any mission visible via RLS, yours or a squadmate's (docs/08 Step 7's approval flow —
   * e.g. the ApprovalBanner looking up a requester's mission title on the reviewer's phone). */
  getMissionById: (missionId: string) => Promise<UserMission | null>;
  getSavedResumeUrl: (userId: string) => Promise<string | null>;
  /** "Ask squad to confirm" (Mission detail, docs/03 #11): assigns a reviewer and flips the
   * mission to `pending_approval`. Throws if no squadmate is eligible. */
  requestApproval: (mission: UserMission, attachmentUrl: string | null) => Promise<void>;
  /** Completes an `approval` mission once it's approved, then awards its XP (docs/08 Step 7). */
  completeApprovalMission: (mission: UserMission, request: ConfirmationRequest) => Promise<void>;
  /** Set by processEvent; the global RewardOverlay reads and clears this. */
  rewardPayload: RewardPayload | null;
  dismissReward: () => void;
};

const GameContext = createContext<GameContextValue | undefined>(undefined);
const aiProvider = getProvider();

export function GameProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;

  const [profile, setProfile] = useState<Profile | null>(null);
  const [freezeAvailableFor, setFreezeAvailableFor] = useState<string | null>(null);
  const [missions, setMissions] = useState<UserMission[]>([]);
  const [stageProgress, setStageProgress] = useState<{ userId: string; counts: StageUnlockCounts | null } | null>(null);
  const [stageUnlockNotice, setStageUnlockNotice] = useState<{ userId: string; message: string } | null>(null);
  const pendingStageUnlocks = useRef<{ userId: string; stages: LogUnlockStage[] } | null>(null);
  const stagesLoadedFor = useRef<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [missionsError, setMissionsError] = useState<string | null>(null);
  const error = profileError ?? missionsError;
  const [rewardPayload, setRewardPayload] = useState<RewardPayload | null>(null);
  const [aiKeyRejected, setAiKeyRejected] = useState(false);
  const pendingPreference = useRef<{ userId: string; enabled: boolean } | null>(null);
  const preferenceVersion = useRef(0);
  const engineQueue = useRef(Promise.resolve());
  const resettingUser = useRef<string | null>(null);
  const personalizingIds = useRef(new Set<string>());
  const missionQueue = useRef(Promise.resolve());
  const profileRead = useRef(0);
  const activeUser = useRef(userId);

  useEffect(() => {
    activeUser.current = userId;
    return () => {
      activeUser.current = null;
    };
  }, [userId]);

  const setAiEnabled = useCallback(async (enabled: boolean) => {
    if (!userId || !profile || pendingPreference.current?.userId === userId) return;
    const previous = profile.aiEnabled;
    const preference = { userId, enabled };
    pendingPreference.current = preference;
    preferenceVersion.current += 1;
    setProfile((current) => current?.id === userId ? { ...current, aiEnabled: enabled } : current);

    try {
      await setAiPreference(userId, enabled);
    } catch (error) {
      setProfile((current) => current?.id === userId ? { ...current, aiEnabled: previous } : current);
      throw error;
    } finally {
      if (pendingPreference.current === preference) {
        pendingPreference.current = null;
        preferenceVersion.current += 1;
      }
    }
  }, [userId, profile]);

  const refreshProfile = useCallback(async () => {
    if (!userId) return;
    const version = preferenceVersion.current;
    const read = ++profileRead.current;
    try {
      const [fresh, streak] = await Promise.all([
        getMyProfile(userId),
        getMyStreak().catch(() => null),
      ]);
      if (activeUser.current !== userId || read !== profileRead.current || version !== preferenceVersion.current) return;
      const pending = pendingPreference.current;
      const current = fresh && streak ? {
        ...fresh,
        dailyStreak: streak.dailyStreak,
        weeklyStreak: streak.weeklyStreak,
        lastActiveDate: streak.lastActiveDate,
        streakFrozenOn: streak.streakFrozenOn,
        bestDailyStreak: Math.max(fresh.bestDailyStreak, streak.bestDailyStreak),
        bestWeeklyStreak: Math.max(fresh.bestWeeklyStreak, streak.bestWeeklyStreak),
      } : fresh;
      setFreezeAvailableFor(current && streak?.canFreeze ? userId : null);
      setProfile(current && pending?.userId === userId ? { ...current, aiEnabled: pending.enabled } : current);
      setProfileError(null);
    } catch (err) {
      if (activeUser.current === userId && read === profileRead.current) {
        setProfileError(userFacingMessage(err, 'Could not load your profile. Try again.'));
      }
    }
  }, [userId]);

  const saveProfileDetails = useCallback(async (details: ProfileDetails) => {
    if (!userId) return;
    await updateProfileDetails(userId, details);
    if (activeUser.current !== userId) return;
    profileRead.current += 1;
    setProfile((current) => current?.id === userId ? { ...current, ...details } : current);
  }, [userId]);

  const applyStreakFreeze = useCallback(async () => {
    try {
      await useMyStreakFreeze();
    } finally {
      await refreshProfile();
    }
  }, [refreshProfile]);

  const takeStageUnlockNotice = useCallback(() => {
    const pending = pendingStageUnlocks.current;
    if (!pending || pending.userId !== userId) return null;
    pendingStageUnlocks.current = null;
    setStageUnlockNotice(null);
    return stageUnlockCelebration(pending.stages);
  }, [userId]);

  const refreshMissions = useCallback(() => {
    async function run() {
      if (!userId || activeUser.current !== userId || resettingUser.current === userId) return;
      let fresh: UserMission[] | undefined;
      try {
        fresh = await listMyMissions(userId);
        if (activeUser.current !== userId || resettingUser.current === userId) return;

        const stages = await reconcileLogStageUnlocks(userId, fresh);
        if (activeUser.current !== userId || resettingUser.current === userId) return;
        setMissions(stages.missions);
        setStageProgress({ userId, counts: stages.counts });
        setMissionsError(null);
        if (stagesLoadedFor.current === userId && stages.unlocked.length > 0) {
          const pending = pendingStageUnlocks.current;
          const unlocked = pending?.userId === userId
            ? [...new Set([...pending.stages, ...stages.unlocked])] : stages.unlocked;
          pendingStageUnlocks.current = { userId, stages: unlocked };
          setStageUnlockNotice({ userId, message: stageUnlockCelebration(unlocked) });
        }
        // Existing history is caught up silently on the first successful load.
        stagesLoadedFor.current = userId;
        if (stages.profileAdvanced) await refreshProfile();
      } catch (err) {
        if (activeUser.current === userId && resettingUser.current !== userId) {
          if (fresh) setMissions(fresh);
          setMissionsError(userFacingMessage(err, 'Could not load your missions. Try again.'));
        }
      }
    }

    const queued = missionQueue.current.then(run);
    missionQueue.current = queued;
    return queued;
  }, [userId, refreshProfile]);

  const personalizeMissions = useCallback(async (batch: UserMission[], stats: UserStats, freshProfile: Profile) => {
    const pending = pendingPreference.current;
    const enabled = pending?.userId === freshProfile.id ? pending.enabled : freshProfile.aiEnabled;
    if (!enabled || !aiProvider.isConfigured() || globalThis.navigator?.onLine === false) return;

    const candidates = batch.filter(({ id, aiTitle, aiTip }) => !aiTitle && !aiTip && !personalizingIds.current.has(id));
    if (candidates.length === 0) return;
    for (const { id } of candidates) personalizingIds.current.add(id);

    try {
      const { missions: copy } = await aiProvider.personalize({
        targetRole: stats.targetRole,
        currentStage: stats.currentStage,
        daysToTarget: stats.daysToTarget,
        weeklyHours: stats.weeklyHours,
        stats: {
          totalApplications: stats.totalApplications,
          responseRatePct: Math.round(stats.responseRate * 100),
          interviews: stats.interviews,
          offers: stats.offers,
          coffeeChats: stats.coffeeChats,
        },
        missions: candidates.map(({ id, templateKey, title, description, reason }) => ({
          id, templateKey, title, description, reason: reason ?? undefined,
        })),
      });
      setAiKeyRejected(false);
      if (copy.length > 0 && activeUser.current === freshProfile.id) {
        await saveMissionAiCopy(freshProfile.id, copy);
        await refreshMissions();
      }
    } catch (error) {
      if (error instanceof AIRequestError && error.keyRejected) {
        setAiKeyRejected(true);
      }
      // A provider or database error must never log the key, prompt, or reply.
      if (__DEV__) console.info('[GameContext] Could not personalize missions. Using built-in copy.');
    } finally {
      for (const { id } of candidates) personalizingIds.current.delete(id);
    }
  }, [refreshMissions]);

  const refresh = useCallback(async () => {
    await Promise.all([refreshProfile(), refreshMissions()]);
  }, [refreshProfile, refreshMissions]);

  // Load fresh whenever the signed-in user changes (including signing out).
  useEffect(() => {
    if (!userId) {
      setProfile(null);
      setMissions([]);
      setStageProgress(null);
      setStageUnlockNotice(null);
      pendingStageUnlocks.current = null;
      stagesLoadedFor.current = null;
      setProfileError(null);
      setMissionsError(null);
      setIsLoading(false);
      return;
    }

    let isCurrent = true;
    setIsLoading(true);

    void refresh().then(() => {
      if (isCurrent) setIsLoading(false);
    });

    return () => {
      isCurrent = false;
    };
  }, [userId, refresh]);

  /**
   * The mission engine trigger (docs/04 §5): fetches fresh profile, missions and log rows
   * itself (never trusts this component's own possibly-stale state), builds `UserStats`
   * (game/stats.ts), then runs both `recommend()` (what's new, game/engine.ts) and
   * `refreshReasons()` (guard rail 4 — keeping existing recommendations' reason lines
   * current, or freezing them once they're no longer true) and saves whatever either one
   * returns. Best-effort — a failure here must never surface as an error for whatever the
   * user just did.
   */
  const runRecommendationEngine = useCallback(() => {
    async function run() {
      if (!userId || activeUser.current !== userId || resettingUser.current === userId) return;
      const preferenceAtStart = preferenceVersion.current;
      try {
        const [freshProfile, freshMissions, applications, coffeeChats, interviews] = await Promise.all([
          getMyProfile(userId),
          listMyMissions(userId),
          listMyApplications(userId),
          listMyCoffeeChats(userId),
          listMyInterviews(userId),
        ]);
        if (!freshProfile || activeUser.current !== userId) return;

        const stats = buildUserStats(
          {
            applications: applications.map((application) => ({
              status: application.status,
              appliedOn: application.appliedOn,
            })),
            coffeeChats,
            interviews,
          },
          {
            currentStage: freshProfile.currentStage as 1 | 2 | 3 | 4 | 5,
            weeklyHours: freshProfile.weeklyHours ?? 0,
            targetRole: freshProfile.targetRole ?? '',
            targetDate: freshProfile.targetDate,
          },
        );

        const now = new Date();
        const recommendations = recommend(stats, freshMissions, now);
        const reasonUpdates = refreshReasons(stats, freshMissions, now);
        const created = await createRecommendedMissions(userId, recommendations);
        if (reasonUpdates.length > 0) await updateMissionReasons(reasonUpdates);
        if (created.length > 0 || reasonUpdates.length > 0) await refreshMissions();

        if (activeUser.current !== userId || preferenceAtStart !== preferenceVersion.current) return;

        // Fresh Supabase reads gate these calls on native. Display the rule
        // missions immediately; provider work runs independently of the engine and UI.
        const recommendationBatch = [...freshMissions, ...created].filter(
          (mission) => mission.source === 'recommended' && mission.status !== 'completed',
        );
        void personalizeMissions(recommendationBatch, stats, freshProfile);

        for (let stage = 2; stage <= freshProfile.currentStage; stage += 1) {
          const stageBatch = freshMissions.filter(
            (mission) => mission.source === 'base' && mission.stage === stage && mission.status !== 'locked',
          );
          if (stageBatch.every((mission) => mission.status === 'completed')) continue;
          void personalizeMissions(stageBatch, stats, freshProfile);
        }
      } catch (err) {
        if (__DEV__) console.info('[GameContext] runRecommendationEngine failed:', err);
      }
    }

    // Foreground, focus, and log saves can all trigger the engine at once.
    const queued = engineQueue.current.then(run);
    engineQueue.current = queued;
    return queued;
  }, [userId, refreshMissions, personalizeMissions]);

  const hasSampleHistory = useCallback(async () => {
    return userId ? hasSampleHistoryRepo(userId) : false;
  }, [userId]);

  const loadSampleHistory = useCallback(async () => {
    if (!userId) throw new UserFacingError('Log in to load sample history.');
    const loaded = await loadSampleHistoryRepo(userId);
    await refresh();
    if (loaded) await runRecommendationEngine();
    return loaded;
  }, [userId, refresh, runRecommendationEngine]);

  const resetMyProgress = useCallback(async () => {
    if (!userId) throw new UserFacingError('Log in to reset your progress.');
    resettingUser.current = userId;
    try {
      // Let in-flight stage and recommendation writes finish before reset replaces the missions.
      await Promise.all([engineQueue.current, missionQueue.current]);
      await resetMyProgressRepo(userId);
      if (activeUser.current === userId) {
        setRewardPayload(null);
        setStageUnlockNotice(null);
        pendingStageUnlocks.current = null;
        stagesLoadedFor.current = null;
      }
    } finally {
      resettingUser.current = null;
    }
    await refresh();
  }, [userId, refresh]);

  // Update streak display when midnight or a timezone change occurs.
  useEffect(() => {
    const calendarKey = () => `${toLocalDateString(new Date())} ${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
    let localCalendar = calendarKey();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      localCalendar = calendarKey();
      void refreshProfile();
      void refreshMissions();
      void runRecommendationEngine();
    });
    const timer = setInterval(() => {
      const nextCalendar = calendarKey();
      if (nextCalendar === localCalendar) return;
      localCalendar = nextCalendar;
      void refreshProfile();
    }, 30_000);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [refreshProfile, refreshMissions, runRecommendationEngine]);

  /**
   * docs/05 §8's order of operations, steps 1–7. Called once per user action with every
   * `XpSource` that action produced, so a log entry that also auto-completes a mission
   * reports one combined total instead of two overlays back to back.
   */
  const processEvent = useCallback(
    async (sources: XpSource[], raidSquadId?: string, onReward: (reward: RewardPayload) => void = setRewardPayload) => {
      if (!userId) return;

      // A Realtime application change can qualify the squad without a local XP action.
      if (sources.length === 0) {
        if (!raidSquadId) return;
        const awarded = await claimWeeklyRaid(raidSquadId);
        if (awarded > 0) await refreshProfile();
        return;
      }

      if (profile?.id !== userId) return;

      const today = new Date();
      const prevLevel = profile.level;

      const hasQualifyingAction = sources.some((source) =>
        source.kind === 'mission' || (source.kind === 'log_entry' && source.entryKind !== 'rejection'),
      );
      const streakUpdate = hasQualifyingAction ? await syncMyStreak().catch(() => null) : null;
      const streakResult = streakUpdate?.streak ?? profile;

      // Pay individual XP separately from streak participation and milestone rewards.
      let perEntryXpToday = await sumTodayPerEntryXp(userId, today);
      let reviewsRewardedToday = await countTodayXpEventsWithReason(userId, REVIEW_REASON, today);
      let xpAwarded = streakUpdate?.xpAwarded ?? 0;
      const processedSources: XpSource[] = [];

      for (const source of sources) {
        if (source.kind === 'mission') {
          const amount = xpForMission(source.mission.templateKey);
          if (amount > 0) {
            const awarded = await awardMissionXp(source.mission.id);
            if (awarded === 0) continue;
            xpAwarded += awarded;
          }
        } else if (source.kind === 'log_entry') {
          const amount = perEntryXp(source.entryKind, perEntryXpToday);
          if (amount === 0 && source.entryKind === 'rejection') continue;
          if (amount > 0) {
            const sourceId = source.entryKind === 'rejection' ? source.applicationId : undefined;
            const awarded = await insertXpEvent(userId, amount, PER_ENTRY_REASON[source.entryKind], undefined, sourceId);
            if (!awarded) continue;
            perEntryXpToday += amount;
            xpAwarded += amount;
          }
        } else {
          const amount = reviewXp(reviewsRewardedToday);
          if (amount > 0) {
            const awarded = await insertXpEvent(userId, amount, REVIEW_REASON, undefined, source.requestId);
            if (!awarded) continue;
            reviewsRewardedToday += 1;
            xpAwarded += amount;
          }
        }
        processedSources.push(source);
      }
      if (processedSources.length === 0 && xpAwarded === 0) {
        if (hasQualifyingAction) await refreshProfile();
        // A rejected application edit still needs the usual recommendation refresh.
        if (sources.some((source) => source.kind === 'log_entry' && source.entryKind === 'rejection')) {
          await runRecommendationEngine();
        }
        return xpAwarded;
      }

      // Step 4: badges. realInterviewApproved/offerApproved come from the missions we
      // already have loaded; reviewsCompleted is every review this user has ever submitted
      // (approve or reject), not capped the way the +15 XP above is (docs/05 §5 vs §2).
      const [applications, coffeeChats, alreadyEarnedBadgeKeys, reviewsCompleted] = await Promise.all([
        listMyApplications(userId),
        listMyCoffeeChats(userId),
        listMyBadgeKeys(userId),
        countMyReviews(userId),
      ]);
      const realInterviewApproved = missions.some(
        (mission) => mission.templateKey === 'S4_REAL_INTERVIEW' && mission.status === 'completed',
      );
      const offerApproved = missions.some(
        (mission) => mission.templateKey === 'S5_LOG_OUTCOME' && mission.status === 'completed',
      );
      const earnedBadgeKeys = newBadges(
        {
          totalApplications: applications.length,
          coffeeChats: coffeeChats.length,
          realInterviewApproved,
          offerApproved,
          reviewsCompleted,
        },
        { dailyStreak: streakResult.dailyStreak, weeklyStreak: streakResult.weeklyStreak },
        alreadyEarnedBadgeKeys,
      );
      for (const badgeKey of earnedBadgeKeys) {
        await awardBadge(userId, badgeKey);
      }

      // Save ordinary XP before checking the raid so a failed claim is safe to retry.
      const xpBeforeRaid = await syncMyXp();
      let xpTotal = xpBeforeRaid;
      try {
        const squads = await listMySquads(userId);
        const results = await Promise.allSettled(squads.filter(({ archivedAt }) => !archivedAt)
          .map(({ id }) => claimWeeklyRaid(id)));
        const raidXp = results.reduce((sum, result) => sum + (result.status === 'fulfilled' ? result.value : 0), 0);
        xpAwarded += raidXp;
        if (raidXp > 0) xpTotal = await syncMyXp();
      } catch (error) {
        // The live squad refresh retries the claim independently of this event.
        if (__DEV__) console.info('[GameContext] Could not check the raid reward.', error);
      }
      const finalLevel = levelFor(xpTotal);

      // Step 6: the RPC writes the raid feed item; individual events use the usual feed.
      if (profile.squadId) {
        const actorName = profile.displayName?.trim() || 'A squadmate';
        for (const source of processedSources) {
          if (source.kind === 'mission') {
            await postActivityFeedItem(
              profile.squadId,
              userId,
              'mission_completed',
              `${actorName} completed ${source.mission.title} 🎉`,
            );
          }
        }
        if (finalLevel > prevLevel) {
          await postActivityFeedItem(
            profile.squadId,
            userId,
            'level_up',
            `${actorName} reached Level ${finalLevel} (${progressWithinLevel(xpTotal).title})! 🆙`,
          );
        }
        for (const badgeKey of earnedBadgeKeys) {
          const badge = getBadgeDef(badgeKey);
          if (badge) {
            await postActivityFeedItem(
              profile.squadId,
              userId,
              'badge_earned',
              `${actorName} earned the ${badge.name} badge ${badge.icon}`,
            );
          }
        }
      }

      // Step 7: present everything earned this event together.
      const earnedBadgeDefs = earnedBadgeKeys.map(getBadgeDef).filter((badge): badge is BadgeDef => Boolean(badge));
      onReward({
        xpAwarded,
        leveledUp: finalLevel > prevLevel,
        newLevel: finalLevel,
        newLevelTitle: progressWithinLevel(xpTotal).title,
        badges: earnedBadgeDefs,
      });

      // Step 8: the recommendation engine (docs/04 §5) — re-run after every mission
      // completion or log entry, now that this event's XP/streaks/badges are all saved.
      await runRecommendationEngine();

      await refreshProfile();
      await refreshMissions();
      return xpAwarded;
    },
    [userId, profile, missions, refreshProfile, refreshMissions, runRecommendationEngine],
  );

  const dismissReward = useCallback(() => setRewardPayload(null), []);

  const completeLinkMission = useCallback(
    async (mission: UserMission, url: string) => {
      const updated = await completeLinkMissionRepo(mission, url);

      // The mission is saved as completed at this point — awarding its XP from here on is
      // best-effort. If it threw instead, a caller's catch block would show an error for
      // what was actually a successful completion, inviting a retry that would re-insert
      // evidence and double-pay this mission's XP.
      try {
        await processEvent([{ kind: 'mission', mission: updated }]);
      } catch (err) {
        if (__DEV__) console.info('[GameContext] processEvent failed after completeLinkMission:', err);
        await refreshMissions();
      }
    },
    [processEvent, refreshMissions],
  );

  const recomputeLogCountMissions = useCallback(async (missionId?: string): Promise<UserMission[]> => {
    if (!userId) return [];
    try {
      return await recomputeLogCountMissionsRepo(userId, missionId);
    } finally {
      await refreshMissions();
    }
  }, [userId, refreshMissions]);

  const getLogCountProgress = useCallback((mission: UserMission) => getLogCountProgressRepo(mission), []);

  const unlockAllStages = useCallback(async () => {
    if (!userId) return;
    await devUnlockAllStagesRepo(userId);
    await refreshMissions();
    void runRecommendationEngine();
  }, [userId, refreshMissions, runRecommendationEngine]);

  const getMissionById = useCallback((missionId: string) => getMissionByIdRepo(missionId), []);

  const requestApproval = useCallback(
    async (mission: UserMission, attachmentUrl: string | null) => {
      if (!userId || !profile?.squadId) throw new Error('You need to be in a squad to do this.');
      await createApprovalRequestRepo(mission, userId, profile.squadId, attachmentUrl);
      await refreshMissions();
    },
    [userId, profile, refreshMissions],
  );

  const completeApprovalMission = useCallback(
    async (mission: UserMission, request: ConfirmationRequest) => {
      const updated = await completeApprovalMissionRepo(mission, {
        url: request.attachmentUrl,
        note: request.comment,
      });
      if (!updated) {
        await refreshMissions();
        return;
      }

      // Same reasoning as completeLinkMission: the mission is already saved as completed
      // at this point, so a processEvent failure from here on is best-effort.
      try {
        await processEvent([{ kind: 'mission', mission: updated }]);
      } catch (err) {
        if (__DEV__) console.info('[GameContext] processEvent failed after completeApprovalMission:', err);
      } finally {
        await refreshMissions();
      }
    },
    [processEvent, refreshMissions],
  );

  const value = useMemo<GameContextValue>(
    () => ({
      profile,
      canUseStreakFreeze: Boolean(userId && userId === freezeAvailableFor),
      applyStreakFreeze,
      missions,
      stageUnlockCounts: stageProgress?.userId === userId ? stageProgress.counts : null,
      stageUnlockNotice: stageUnlockNotice?.userId === userId ? stageUnlockNotice.message : null,
      takeStageUnlockNotice,
      aiEnabled: Boolean(profile?.aiEnabled && aiProvider.isConfigured()),
      aiKeyRejected,
      setAiEnabled,
      saveProfileDetails,
      isLoading,
      error,
      refreshProfile,
      refreshMissions,
      refresh,
      hasSampleHistory,
      loadSampleHistory,
      resetMyProgress,
      completeLinkMission,
      recomputeLogCountMissions,
      getLogCountProgress,
      unlockAllStages,
      processEvent,
      runRecommendationEngine,
      getMissionById,
      getSavedResumeUrl,
      requestApproval,
      completeApprovalMission,
      rewardPayload,
      dismissReward,
    }),
    [
      profile,
      userId,
      freezeAvailableFor,
      applyStreakFreeze,
      missions,
      stageProgress,
      stageUnlockNotice,
      takeStageUnlockNotice,
      aiKeyRejected,
      setAiEnabled,
      saveProfileDetails,
      isLoading,
      error,
      refreshProfile,
      refreshMissions,
      refresh,
      hasSampleHistory,
      loadSampleHistory,
      resetMyProgress,
      completeLinkMission,
      recomputeLogCountMissions,
      getLogCountProgress,
      unlockAllStages,
      processEvent,
      runRecommendationEngine,
      getMissionById,
      requestApproval,
      completeApprovalMission,
      rewardPayload,
      dismissReward,
    ],
  );

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
}

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used inside a <GameProvider>.');
  return ctx;
}
