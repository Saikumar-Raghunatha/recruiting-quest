// Loads squad details, reviews, raid progress and activity, and keeps them current through Realtime.

import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/context/AuthContext';
import { useGame } from '@/context/GameContext';
import { raidCalendarDay } from '@/game/raid';
import { buildSquadStats } from '@/game/stats';
import { supabase } from '@/lib/supabase';
import { listForSquad, listMySquadRequests, respond as respondRepo, type ConfirmationRequest } from '@/repo/approvalsRepo';
import { listActivityFeed, type ActivityFeedItem } from '@/repo/feedRepo';
import { listSquadMembers, type SquadMember } from '@/repo/profilesRepo';
import {
  archiveSquad, getSquad, leaveSquad, listMySquads, listSquadMissions, listSquadWeekApplications,
  openSquadMission, removeSquadMember, selectActiveSquad, setSquadMission, transferSquadOwnership,
  updateSquadSettings, type Squad, type SquadMission, type SquadSummary,
} from '@/repo/squadsRepo';
import { toLocalDateString } from '@/utils/dates';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError, userFacingMessage } from '@/utils/userFacingError';

function removeChannel(channel: ReturnType<typeof supabase.channel>) {
  void supabase.removeChannel(channel).catch((error) => logSupabaseError('Realtime cleanup', error));
}

type RespondContext = { reviewerId: string; reviewerName: string; requesterName: string; missionTitle: string };

type SquadContextValue = {
  squad: Squad | null;
  squads: SquadSummary[];
  squadMissions: SquadMission[];
  myRequests: ConfirmationRequest[];
  switchSquad: (id: string) => Promise<void>;
  refreshMemberships: () => Promise<void>;
  leave: (id?: string) => Promise<void>;
  getInviteCode: (id: string) => Promise<string>;
  archive: () => Promise<void>;
  removeMember: (id: string) => Promise<void>;
  transferOwnership: (id: string) => Promise<void>;
  changeMission: (key: string, assigned: boolean) => Promise<void>;
  openMission: (key: string) => Promise<string>;
  viewArchive: (id: string) => Promise<{ squad: Squad; missions: SquadMission[] } | null>;
  members: SquadMember[];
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
  const membershipsRead = useRef(0);
  const personalRequestsRead = useRef(0);
  const [allSquads, setAllSquads] = useState<{ userId: string; squads: SquadSummary[] }>();
  const [personalRequests, setPersonalRequests] = useState<{ userId: string; rows: ConfirmationRequest[] }>();
  const [membershipsError, setMembershipsError] = useState<string | null>(null);
  const [squadMissions, setSquadMissions] = useState<{ squadId: string; rows: SquadMission[] }>();
  const [squad, setSquad] = useState<Squad | null>(null);
  const [raidDay, setRaidDay] = useState(raidCalendarDay);
  const [members, setMembers] = useState<SquadMember[]>([]);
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

  const refreshMemberships = useCallback(async () => {
    if (!userId) return;
    const version = ++membershipsRead.current;
    try {
      const squads = await listMySquads(userId);
      if (version === membershipsRead.current) {
        setAllSquads({ userId, squads });
        setMembershipsError(null);
      }
    } catch (err) {
      if (version === membershipsRead.current) {
        setMembershipsError(userFacingMessage(err, 'Could not load your squads. Pull down to try again.'));
      }
    }
  }, [userId]);

  const refreshMyRequests = useCallback(async () => {
    if (!userId) return;
    const version = ++personalRequestsRead.current;
    try {
      const rows = await listMySquadRequests(userId);
      if (version === personalRequestsRead.current) setPersonalRequests({ userId, rows });
    } catch (err) {
      logSupabaseError('Refresh personal review requests', err);
    }
  }, [userId]);

  useEffect(() => {
    void refreshMemberships();
    void refreshMyRequests();
    if (!userId) return undefined;
    const channel = supabase.channel(`my-squads-${userId}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'squad_members', filter: `user_id=eq.${userId}` },
        () => void refreshMemberships())
      .on('postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'squad_members' },
        () => void refreshMemberships())
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'squads' },
        () => void refreshMemberships())
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'confirmation_requests', filter: `requester_id=eq.${userId}` },
        () => void refreshMyRequests())
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'confirmation_requests', filter: `reviewer_id=eq.${userId}` },
        () => void refreshMyRequests())
      .subscribe(() => {
        void refreshMemberships();
        void refreshMyRequests();
      });
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refreshMemberships();
        void refreshMyRequests();
      }
    });
    return () => {
      membershipsRead.current += 1;
      personalRequestsRead.current += 1;
      subscription.remove();
      removeChannel(channel);
    };
  }, [userId, refreshMemberships, refreshMyRequests]);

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
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'membership_progress', filter: `user_id=eq.${userId}` },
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
    if (!squadId || !userId) return;
    const version = ++loadVersion.current;
    const today = raidCalendarDay();

    // Publish the roster as soon as it loads, even if reviews or weekly applications fail.
    const loadRoster = async () => {
      const [details, roster] = await Promise.all([getSquad(squadId, today), listSquadMembers(squadId)]);
      if (version !== loadVersion.current) return;
      if (!details || details.archivedAt) throw new Error('Could not load your squad. Pull down to try again.');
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
      listSquadMissions(squadId).then((rows) => {
        if (version === loadVersion.current) setSquadMissions({ squadId, rows });
      }),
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
  }, [squadId, userId]);

  const refresh = useCallback(async () => {
    await Promise.all([refreshProfile(), loadAll(), refreshMemberships(), refreshMyRequests()]);
  }, [refreshProfile, loadAll, refreshMemberships, refreshMyRequests]);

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
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'squad_members', filter: `squad_id=eq.${squadId}` },
        () => void loadAll())
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'squad_members' },
        () => void loadAll())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'squad_mission_credits', filter: `squad_id=eq.${squadId}` },
        () => void loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'coffee_chats' }, () => void loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'interviews' }, () => void loadAll())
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
        { event: 'UPDATE', schema: 'public', table: 'membership_progress', filter: `squad_id=eq.${squadId}` },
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
      const request = personalRequests?.rows.find((row) => row.id === requestId);
      if (!request) throw new Error('This review request is no longer available.');
      const updated = await respondRepo(requestId, decision, comment, { squadId: request.squadId, ...context });
      await Promise.all([loadAll(), refreshMyRequests()]);
      return updated;
    },
    [personalRequests, loadAll, refreshMyRequests],
  );

  const saveSettings = useCallback(async (maxSize: number | null, weeklyGoal: number | null) => {
    if (!squadId) throw new Error('You need to be in a squad to do this.');
    await updateSquadSettings(squadId, maxSize, weeklyGoal);
    await loadAll();
  }, [squadId, loadAll]);

  const switchSquad = useCallback(async (id: string) => {
    await selectActiveSquad(id);
    await refreshProfile();
  }, [refreshProfile]);

  const leave = useCallback(async (id = squadId) => {
    if (!id) return;
    await leaveSquad(id);
    await Promise.all([refreshProfile(), refreshMemberships()]);
  }, [squadId, refreshProfile, refreshMemberships]);

  const getInviteCode = useCallback(async (id: string) => {
    const details = await getSquad(id);
    if (!details || details.archivedAt) throw new UserFacingError('That squad no longer has an invite code.');
    return details.inviteCode;
  }, []);

  const archive = useCallback(async () => {
    if (!squadId) return;
    await archiveSquad(squadId);
    await Promise.all([refreshProfile(), refreshMemberships()]);
  }, [squadId, refreshProfile, refreshMemberships]);

  const removeMember = useCallback(async (id: string) => {
    if (!squadId) return;
    await removeSquadMember(squadId, id);
    await loadAll();
  }, [squadId, loadAll]);

  const transferOwnership = useCallback(async (id: string) => {
    if (!squadId) return;
    await transferSquadOwnership(squadId, id);
    await loadAll();
  }, [squadId, loadAll]);

  const changeMission = useCallback(async (key: string, assigned: boolean) => {
    if (!squadId) return;
    await setSquadMission(squadId, key, assigned);
    await loadAll();
  }, [squadId, loadAll]);

  const openMission = useCallback(async (key: string) => {
    if (!squadId) throw new Error('Choose a squad first.');
    return openSquadMission(squadId, key);
  }, [squadId]);

  const viewArchive = useCallback(async (id: string) => {
    if (!userId) return null;
    const [details, assignments] = await Promise.all([getSquad(id), listSquadMissions(id)]);
    return details?.archivedAt ? { squad: details, missions: assignments } : null;
  }, [userId]);

  const value = useMemo<SquadContextValue>(
    () => ({
      squad: squad?.id === squadId ? squad : null,
      squads: allSquads?.userId === userId ? allSquads.squads : [],
      myRequests: personalRequests?.userId === userId ? personalRequests.rows : [],
      squadMissions: squadMissions?.squadId === squadId ? squadMissions.rows : [],
      switchSquad, refreshMemberships, leave, getInviteCode, archive, removeMember, transferOwnership, changeMission, openMission, viewArchive,
      members: squad?.id === squadId ? members : [],
      stats: squad?.id === squadId ? stats : null,
      feed: squad?.id === squadId ? feed : [],
      requests: squad?.id === squadId ? requests : [],
      isLoading: isLoading || profileLoading,
      error: error ?? raidError ?? membershipsError ?? (squadId ? null : profileError),
      refresh, respondToRequest, saveSettings,
    }),
    [squadId, squad, members, stats, feed, requests, isLoading, error, raidError, profileLoading, profileError, refresh, respondToRequest, saveSettings, allSquads, personalRequests, userId, squadMissions,
      switchSquad, refreshMemberships, leave, getInviteCode, archive, removeMember, transferOwnership, changeMission, openMission, viewArchive, membershipsError],
  );

  return <SquadContext.Provider value={value}>{children}</SquadContext.Provider>;
}

export function useSquad(): SquadContextValue {
  const ctx = useContext(SquadContext);
  if (!ctx) throw new Error('useSquad must be used inside a <SquadProvider>.');
  return ctx;
}
