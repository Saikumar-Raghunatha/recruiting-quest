// The signed-in user's profile and missions, loaded once here instead of by every screen
// (docs/07 §3: screens use context hooks, never repo/ directly). Journey, Mission detail
// and Me all read from this instead of calling profilesRepo/missionsRepo themselves.
// Step 6 adds XP/processEvent() into this same context, per docs/07 §2.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useAuth } from '@/context/AuthContext';
import {
  completeLinkMission as completeLinkMissionRepo,
  devUnlockAllStages as devUnlockAllStagesRepo,
  getLogCountProgress as getLogCountProgressRepo,
  listMyMissions,
  recomputeLogCountMissions as recomputeLogCountMissionsRepo,
  type UserMission,
} from '@/repo/missionsRepo';
import { getMyProfile, type Profile } from '@/repo/profilesRepo';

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
  /** Re-checks log_count missions against the latest log entries; call after any log change. */
  recomputeLogCountMissions: () => Promise<void>;
  /** How many qualifying entries a log_count mission has right now (docs/03 #11). */
  getLogCountProgress: (mission: UserMission) => Promise<number>;
  /** Dev tools "Unlock all stages" (Me tab, docs/08 Step 4). */
  unlockAllStages: () => Promise<void>;
};

const GameContext = createContext<GameContextValue | undefined>(undefined);

export function GameProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;

  const [profile, setProfile] = useState<Profile | null>(null);
  const [missions, setMissions] = useState<UserMission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  const completeLinkMission = useCallback(
    async (mission: UserMission, url: string) => {
      const updated = await completeLinkMissionRepo(mission, url);
      setMissions((current) => current.map((m) => (m.id === updated.id ? updated : m)));
    },
    [],
  );

  const recomputeLogCountMissions = useCallback(async () => {
    if (!userId) return;
    await recomputeLogCountMissionsRepo(userId);
    await refreshMissions();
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
    ],
  );

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
}

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used inside a <GameProvider>.');
  return ctx;
}
