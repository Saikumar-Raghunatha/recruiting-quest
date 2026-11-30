// Loads squad details, reviews, raid progress and activity, and keeps them current through Realtime.

import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/context/AuthContext';
import { useGame } from '@/context/GameContext';
import { raidCalendarDay } from '@/game/raid';
import { buildSquadStats } from '@/game/stats';
import { supabase } from '@/lib/supabase';
import { listForSquad, respond as respondRepo, type ConfirmationRequest } from '@/repo/approvalsRepo';
import { listActivityFeed, type ActivityFeedItem } from '@/repo/feedRepo';
import { listSquadMembers, type Profile } from '@/repo/profilesRepo';
import { getSquad, listSquadWeekApplications, updateSquadSettings, type Squad } from '@/repo/squadsRepo';
import { toLocalDateString } from '@/utils/dates';
import { logSupabaseError } from '@/utils/devLog';
import { userFacingMessage } from '@/utils/userFacingError';

function removeChannel(channel: ReturnType<typeof supabase.channel>) {
  void supabase.removeChannel(channel).catch((error) => logSupabaseError('Realtime cleanup', error));
}

type RespondContext = { reviewerId: string; reviewerName: string; requesterName: string; missionTitle: string };

type SquadContextValue = {
  squad: Squad | null;
  members: Profile[];
  stats: ReturnType<typeof buildSquadStats> | null;
  feed: ActivityFeedItem[];
  requests: ConfirmationRequest[];
  /** True only while the very first load is in flight. */
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  saveSettings: (maxSize: number | null, weeklyGoal: number | null) => Promise<void>;
  /** Records the reviewer's decision, then refreshes immediately (docs/08 Step 7). */
  respondToRequest: (
    requestId: string,
    decision: 'approved' | 'rejected',
    comment: string,
    context: RespondContext,
  ) => Promise<ConfirmationRequest>;
};

const SquadContext = createContext<SquadContextValue | undefined>(undefined);

export function SquadProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;

  const { profile, processEvent, refreshProfile, isLoading: profileLoading, error: profileError } = useGame();
  const squadId = profile?.id === userId ? profile.squadId : null;
  const loadVersion = useRef(0);
  const [squad, setSquad] = useState<Squad | null>(null);
  const [raidDay, setRaidDay] = useState(raidCalendarDay);
  const [members, setMembers] = useState<Profile[]>([]);
  const [applications, setApplications] = useState<{
    squadId: string;
    dates: Awaited<ReturnType<typeof listSquadWeekApplications>>;
  } | null>(null);
  const stats = useMemo(() => squad?.id === squadId
    ? buildSquadStats(members, applications?.squadId === squadId ? applications.dates : null, squad.weeklyRaidTarget, new Date(), raidDay)
    : null, [squad, squadId, members, applications, raidDay]);
  const [raidError, setRaidError] = useState<string | null>(null);
  const [feed, setFeed] = useState<ActivityFeedItem[]>([]);
  const [requests, setRequests] = useState<ConfirmationRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Follow the current user's membership even if they leave this squad.
  useEffect(() => {
    if (!userId) return undefined;
    const channel = supabase
      .channel(`raid-profile-${userId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` },
        () => void refreshProfile(),
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void refreshProfile();
      });
    return () => {
      removeChannel(channel);
    };
  }, [userId, refreshProfile]);

  // Fallback during onboarding, where the profile and squad can appear after sign-in.
  useEffect(() => {
    if (!userId || squadId) return undefined;
    const timer = setInterval(() => void refreshProfile(), 3000);
    return () => clearInterval(timer);
  }, [userId, squadId, refreshProfile]);

  const loadAll = useCallback(async () => {
    if (!squadId) return;
    const version = ++loadVersion.current;
    const today = raidCalendarDay();

    // Publish the roster as soon as it loads, even if reviews or weekly applications fail.
    const loadRoster = async () => {
      const [details, roster] = await Promise.all([getSquad(squadId, today), listSquadMembers(squadId)]);
      if (version !== loadVersion.current) return;
      if (!details) throw new Error('Could not load your squad. Pull down to try again.');
      setSquad(details);
      setRaidDay(today);
      setMembers(roster);

      try {
        const dates = await listSquadWeekApplications(squadId, today);
        if (version === loadVersion.current) setApplications({ squadId, dates });
      } catch (err) {
        if (version === loadVersion.current) setApplications(null);
        throw err;
      }
    };

    const results = await Promise.allSettled([
      loadRoster(),
      listActivityFeed(squadId).then((items) => {
        if (version === loadVersion.current) setFeed(items);
      }),
      listForSquad(squadId).then((items) => {
        if (version === loadVersion.current) setRequests(items);
      }),
    ]);
    if (version !== loadVersion.current) return;
    const failure = results.find((result) => result.status === 'rejected');
    setError(failure ? userFacingMessage(failure.reason, 'Could not load all squad data. Pull down to try again.') : null);
    setIsLoading(false);
  }, [squadId]);

  const refresh = useCallback(async () => {
    await Promise.all([refreshProfile(), loadAll()]);
  }, [refreshProfile, loadAll]);

  // Initial load whenever squadId changes; clears everything on sign-out or "no squad yet".
  useEffect(() => {
    if (!squadId) {
      setSquad(null);
      setMembers([]);
      setApplications(null);
      setRaidError(null);
      setError(null);
      setFeed([]);
      setRequests([]);
      setIsLoading(false);
      return;
    }

    setFeed([]);
    setRequests([]);
    setIsLoading(true);
    void loadAll();
    return () => {
      loadVersion.current += 1;
    };
  }, [squadId, loadAll]);

  // Re-fetch on subscription as well as changes to catch rows written before it was ready.
  useEffect(() => {
    if (!squadId) return undefined;

    const channel = supabase
      .channel(`squad-${squadId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'squads', filter: `id=eq.${squadId}` },
        () => void loadAll(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'confirmation_requests', filter: `squad_id=eq.${squadId}` },
        () => void loadAll(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'activity_feed', filter: `squad_id=eq.${squadId}` },
        () => void loadAll(),
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `squad_id=eq.${squadId}` },
        () => void loadAll(),
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void loadAll();
      });

    return () => {
      removeChannel(channel);
    };
  }, [squadId, loadAll]);

  // Realtime limits in() filters to 100 values. Larger squads rely on application RLS.
  const applicationFilter = squad?.id === squadId && members.length > 0 && members.length <= 100
    ? `user_id=in.(${members.map(({ id }) => id).sort().join(',')})`
    : undefined;
  useEffect(() => {
    if (!squadId) return undefined;

    const channel = supabase
      .channel(`raid-applications-${squadId}-${applicationFilter ?? 'visible'}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'applications', filter: applicationFilter }, () => void loadAll())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'applications', filter: applicationFilter }, () => void loadAll())
      // Delete events may carry only the primary key. Re-read only RLS-visible applications.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'applications' }, () => void loadAll())
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void loadAll();
      });

    return () => {
      removeChannel(channel);
    };
  }, [squadId, applicationFilter, loadAll]);

  const checkRaid = useEffectEvent((id: string) => processEvent([], id));
  useEffect(() => {
    if (!squadId || squad?.id !== squadId || !stats?.raid?.reached) {
      setRaidError(null);
      return undefined;
    }
    let current = true;
    checkRaid(squadId)
      .then(() => { if (current) setRaidError(null); })
      .catch((err) => {
        if (current) setRaidError(userFacingMessage(err, 'Could not check the raid reward.'));
      });
    return () => { current = false; };
  }, [squadId, squad?.id, stats]);

  // Catch events missed while backgrounded, and refresh days left across local midnight.
  useEffect(() => {
    if (!squadId) return undefined;
    const calendarDays = () => {
      const now = new Date();
      return `${toLocalDateString(now)}/${toLocalDateString(raidCalendarDay(now))}`;
    };
    let day = calendarDays();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        day = calendarDays();
        void loadAll();
        void refreshProfile();
      }
    });
    const timer = setInterval(() => {
      const today = calendarDays();
      if (today !== day) {
        day = today;
        void loadAll();
      }
    }, 30_000);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [squadId, loadAll, refreshProfile]);

  const respondToRequest = useCallback(
    async (
      requestId: string,
      decision: 'approved' | 'rejected',
      comment: string,
      context: RespondContext,
    ): Promise<ConfirmationRequest> => {
      if (!squadId) throw new Error('You need to be in a squad to do this.');
      const updated = await respondRepo(requestId, decision, comment, { squadId, ...context });
      await loadAll();
      return updated;
    },
    [squadId, loadAll],
  );

  const saveSettings = useCallback(async (maxSize: number | null, weeklyGoal: number | null) => {
    if (!squadId) throw new Error('You need to be in a squad to do this.');
    await updateSquadSettings(squadId, maxSize, weeklyGoal);
    await loadAll();
  }, [squadId, loadAll]);

  const value = useMemo<SquadContextValue>(
    () => ({
      squad: squad?.id === squadId ? squad : null,
      members: squad?.id === squadId ? members : [],
      stats: squad?.id === squadId ? stats : null,
      feed: squad?.id === squadId ? feed : [],
      requests: squad?.id === squadId ? requests : [],
      isLoading: isLoading || profileLoading,
      error: error ?? raidError ?? (squadId ? null : profileError),
      refresh, respondToRequest, saveSettings,
    }),
    [squadId, squad, members, stats, feed, requests, isLoading, error, raidError, profileLoading, profileError, refresh, respondToRequest, saveSettings],
  );

  return <SquadContext.Provider value={value}>{children}</SquadContext.Provider>;
}

export function useSquad(): SquadContextValue {
  const ctx = useContext(SquadContext);
  if (!ctx) throw new Error('useSquad must be used inside a <SquadProvider>.');
  return ctx;
}
