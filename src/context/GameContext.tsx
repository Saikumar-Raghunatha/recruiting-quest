// The signed-in user's profile and missions, loaded once here instead of by every screen
// (docs/07 §3: screens use context hooks, never repo/ directly). Journey, Mission detail
// and Me all read from this instead of calling profilesRepo/missionsRepo themselves.
//
// processEvent() is the one function that runs docs/05 §8's order of operations (steps
// 1–7; step 8, the recommendation engine, is Step 8's job — see the hook marked below) and
// sets `rewardPayload`, which the global <RewardOverlay/> (rendered once in app/_layout.tsx)
// reads and shows.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useAuth } from '@/context/AuthContext';
import { getBadgeDef, type BadgeDef } from '@/game/catalog';
import { newBadges } from '@/game/badges';
import { hasAlreadyPaidRaid, raidProgress, raidReason, RAID_PAYOUT_XP } from '@/game/raid';
import { MILESTONE_REASON, MILESTONE_XP, updateStreaks } from '@/game/streaks';
import { levelFor, perEntryXp, PER_ENTRY_REASON, progressWithinLevel, xpForMission, type PerEntryKind } from '@/game/xp';
import { awardBadge, listMyBadgeKeys } from '@/repo/badgesRepo';
import { listMyApplications, listMyCoffeeChats } from '@/repo/logsRepo';
import {
  completeLinkMission as completeLinkMissionRepo,
  devUnlockAllStages as devUnlockAllStagesRepo,
  getLogCountProgress as getLogCountProgressRepo,
  listMyMissions,
  recomputeLogCountMissions as recomputeLogCountMissionsRepo,
  type UserMission,
} from '@/repo/missionsRepo';
import { getMyProfile, type Profile } from '@/repo/profilesRepo';
import { getSquad, getSquadWeeklyApplicationCount } from '@/repo/squadsRepo';
import {
  insertXpEvent,
  listMyXpReasons,
  postActivityFeedItem,
  sumTodayPerEntryXp,
  updateStreakFields,
  updateXpAndLevel,
} from '@/repo/xpRepo';

/** One thing that just happened and might be worth XP (docs/05 §8, "write the row(s)"). */
export type XpSource = { kind: 'mission'; mission: UserMission } | { kind: 'log_entry'; entryKind: PerEntryKind };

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
  missions: UserMission[];
  /** True only while the very first load is in flight. */
  isLoading: boolean;
  error: string | null;
  refreshProfile: () => Promise<void>;
  refreshMissions: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Validates nothing itself — the caller checks the link first (src/game/links.ts). */
  completeLinkMission: (mission: UserMission, url: string) => Promise<void>;
  /** Re-checks log_count missions against the latest log entries; call after any log change.
   * Returns the missions that were just auto-completed (empty most of the time). */
  recomputeLogCountMissions: () => Promise<UserMission[]>;
  /** How many qualifying entries a log_count mission has right now (docs/03 #11). */
  getLogCountProgress: (mission: UserMission) => Promise<number>;
  /** Dev tools "Unlock all stages" (Me tab, docs/08 Step 4). */
  unlockAllStages: () => Promise<void>;
  /** Runs docs/05 §8 steps 1–7 for everything in `sources` as one combined event. */
  processEvent: (sources: XpSource[]) => Promise<void>;
  /** Set by processEvent; the global RewardOverlay reads and clears this. */
  rewardPayload: RewardPayload | null;
  dismissReward: () => void;
};

const GameContext = createContext<GameContextValue | undefined>(undefined);

export function GameProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;

  const [profile, setProfile] = useState<Profile | null>(null);
  const [missions, setMissions] = useState<UserMission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rewardPayload, setRewardPayload] = useState<RewardPayload | null>(null);

  const refreshProfile = useCallback(async () => {
    if (!userId) return;
    try {
      setProfile(await getMyProfile(userId));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    }
  }, [userId]);

  const refreshMissions = useCallback(async () => {
    if (!userId) return;
    try {
      setMissions(await listMyMissions(userId));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    }
  }, [userId]);

  const refresh = useCallback(async () => {
    await Promise.all([refreshProfile(), refreshMissions()]);
  }, [refreshProfile, refreshMissions]);

  // Load fresh whenever the signed-in user changes (including signing out).
  useEffect(() => {
    if (!userId) {
      setProfile(null);
      setMissions([]);
      setIsLoading(false);
      return;
    }

    let isCurrent = true;
    setIsLoading(true);

    Promise.all([getMyProfile(userId), listMyMissions(userId)])
      .then(([profileResult, missionsResult]) => {
        if (!isCurrent) return;
        setProfile(profileResult);
        setMissions(missionsResult);
        setError(null);
      })
      .catch((err) => {
        if (isCurrent) setError(err instanceof Error ? err.message : 'Something went wrong.');
      })
      .finally(() => {
        if (isCurrent) setIsLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [userId]);

  /**
   * docs/05 §8's order of operations, steps 1–7. Called once per user action with every
   * `XpSource` that action produced, so a log entry that also auto-completes a mission
   * reports one combined total instead of two overlays back to back.
   */
  const processEvent = useCallback(
    async (sources: XpSource[]) => {
      if (!userId || !profile || sources.length === 0) return;

      const today = new Date();
      const startingXpTotal = profile.xpTotal;
      const prevLevel = profile.level;

      // Steps 1–2: write each source's xp_events row, summing as we go.
      let perEntryXpToday = await sumTodayPerEntryXp(userId, today);
      let xpTotal = startingXpTotal;

      for (const source of sources) {
        if (source.kind === 'mission') {
          const amount = xpForMission(source.mission.templateKey);
          if (amount > 0) {
            await insertXpEvent(userId, amount, `Completed: ${source.mission.title}`, source.mission.id);
            xpTotal += amount;
          }
        } else {
          const amount = perEntryXp(source.entryKind, perEntryXpToday);
          perEntryXpToday += amount;
          if (amount > 0) {
            await insertXpEvent(userId, amount, PER_ENTRY_REASON[source.entryKind]);
            xpTotal += amount;
          }
        }
      }

      // Step 3: streaks + milestone XP (milestone XP goes back through steps 1–2; the
      // streak update itself isn't re-run for it, per docs/05 §8).
      const streakResult = updateStreaks(
        { dailyStreak: profile.dailyStreak, weeklyStreak: profile.weeklyStreak, lastActiveDate: profile.lastActiveDate },
        today,
      );
      for (const milestone of streakResult.milestones) {
        const amount = MILESTONE_XP[milestone];
        await insertXpEvent(userId, amount, MILESTONE_REASON[milestone]);
        xpTotal += amount;
      }

      await updateStreakFields(userId, {
        dailyStreak: streakResult.dailyStreak,
        weeklyStreak: streakResult.weeklyStreak,
        bestDailyStreak: Math.max(profile.bestDailyStreak, streakResult.dailyStreak),
        bestWeeklyStreak: Math.max(profile.bestWeeklyStreak, streakResult.weeklyStreak),
        lastActiveDate: streakResult.lastActiveDate,
      });

      // Step 4: badges. realInterviewApproved/offerApproved come from the missions we
      // already have loaded; reviewsCompleted is always 0 until Step 7 counts reviews.
      const [applications, coffeeChats, alreadyEarnedBadgeKeys] = await Promise.all([
        listMyApplications(userId),
        listMyCoffeeChats(userId),
        listMyBadgeKeys(userId),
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
          reviewsCompleted: 0,
        },
        { dailyStreak: streakResult.dailyStreak, weeklyStreak: streakResult.weeklyStreak },
        alreadyEarnedBadgeKeys,
      );
      for (const badgeKey of earnedBadgeKeys) {
        await awardBadge(userId, badgeKey);
      }

      // Step 5: squad raid — a best-effort, per-user payout (see src/game/raid.ts for why
      // checking only this user's own xp_events is correct even though the raid is squad-wide).
      if (profile.squadId) {
        try {
          const squad = await getSquad(profile.squadId);
          if (squad) {
            const weeklyCount = await getSquadWeeklyApplicationCount(profile.squadId, today);
            if (raidProgress(weeklyCount, squad.weeklyRaidTarget).reached) {
              const myReasons = await listMyXpReasons(userId);
              if (!hasAlreadyPaidRaid(myReasons, today)) {
                await insertXpEvent(userId, RAID_PAYOUT_XP, raidReason(today));
                xpTotal += RAID_PAYOUT_XP;
              }
            }
          }
        } catch {
          // Best-effort — a raid-check failure shouldn't block the rest of this event.
        }
      }

      const finalLevel = levelFor(xpTotal);
      await updateXpAndLevel(userId, xpTotal, finalLevel);

      // Step 6: feed items (mission_completed, level_up, badge_earned — no raid feed item
      // yet, see Known issues: activity_feed's type CHECK has no row for it).
      if (profile.squadId) {
        const actorName = profile.displayName?.trim() || 'A squadmate';
        for (const source of sources) {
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

      // Step 7: the reward overlay, with everything earned this event at once.
      const earnedBadgeDefs = earnedBadgeKeys.map(getBadgeDef).filter((badge): badge is BadgeDef => Boolean(badge));
      setRewardPayload({
        xpAwarded: xpTotal - startingXpTotal,
        leveledUp: finalLevel > prevLevel,
        newLevel: finalLevel,
        newLevelTitle: progressWithinLevel(xpTotal).title,
        badges: earnedBadgeDefs,
      });

      // Step 8 hook (Step 8 — the recommendation engine, topic 4 §5): once src/game/engine.ts
      // exists, call it here with the user's latest UserStats and save any new
      // `source: 'recommended'` missions it returns.

      await refreshProfile();
      await refreshMissions();
    },
    [userId, profile, missions, refreshProfile, refreshMissions],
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
        if (__DEV__) console.error('[GameContext] processEvent failed after completeLinkMission:', err);
        await refreshMissions();
      }
    },
    [processEvent, refreshMissions],
  );

  const recomputeLogCountMissions = useCallback(async (): Promise<UserMission[]> => {
    if (!userId) return [];
    const completed = await recomputeLogCountMissionsRepo(userId);
    await refreshMissions();
    return completed;
  }, [userId, refreshMissions]);

  const getLogCountProgress = useCallback((mission: UserMission) => getLogCountProgressRepo(mission), []);

  const unlockAllStages = useCallback(async () => {
    if (!userId) return;
    await devUnlockAllStagesRepo(userId);
    await refreshMissions();
  }, [userId, refreshMissions]);

  const value = useMemo<GameContextValue>(
    () => ({
      profile,
      missions,
      isLoading,
      error,
      refreshProfile,
      refreshMissions,
      refresh,
      completeLinkMission,
      recomputeLogCountMissions,
      getLogCountProgress,
      unlockAllStages,
      processEvent,
      rewardPayload,
      dismissReward,
    }),
    [
      profile,
      missions,
      isLoading,
      error,
      refreshProfile,
      refreshMissions,
      refresh,
      completeLinkMission,
      recomputeLogCountMissions,
      getLogCountProgress,
      unlockAllStages,
      processEvent,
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
