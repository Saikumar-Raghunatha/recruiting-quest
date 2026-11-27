// The signed-in user's squad: members, the live activity feed, and confirmation_requests —
// loaded once here and kept fresh with Supabase Realtime (docs/07 §3: components use
// context hooks, never repo/ directly). The Squad tab and the global ApprovalBanner both
// read from this.
//
// Deliberately independent of GameContext (no import either direction, so there's no
// provider-order requirement or circular-import risk): it looks up its own squad id via
// profilesRepo instead of reading GameContext's profile. Anything that needs BOTH squad
// data and game data (the ApprovalBanner, Mission detail's "Ask squad to confirm") calls
// both hooks itself — see src/components/ApprovalBanner.tsx.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { listForSquad, respond as respondRepo, type ConfirmationRequest } from '@/repo/approvalsRepo';
import { listActivityFeed, type ActivityFeedItem } from '@/repo/feedRepo';
import { getMyProfile, listSquadMembers, type Profile } from '@/repo/profilesRepo';
import { getSquad, type Squad } from '@/repo/squadsRepo';

type RespondContext = { reviewerId: string; reviewerName: string; requesterName: string; missionTitle: string };

type SquadContextValue = {
  squad: Squad | null;
  members: Profile[];
  feed: ActivityFeedItem[];
  requests: ConfirmationRequest[];
  /** True only while the very first load is in flight. */
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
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

  const [squadId, setSquadId] = useState<string | null>(null);
  const [squad, setSquad] = useState<Squad | null>(null);
  const [members, setMembers] = useState<Profile[]>([]);
  const [feed, setFeed] = useState<ActivityFeedItem[]>([]);
  const [requests, setRequests] = useState<ConfirmationRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Find which squad (if any) the signed-in user is in. A brand-new account signs up,
  // onboards and creates/joins a squad all in this same session — profiles.squad_id goes
  // from null to set partway through, with no sign-out in between to re-trigger a plain
  // "only on userId change" effect. So while there's no squad yet, poll every few seconds
  // (cheap — it's a single-row lookup) until there is one; the effect stops re-scheduling
  // itself the moment `squadId` becomes non-null, since its own guard below then returns.
  useEffect(() => {
    if (!userId) {
      setSquadId(null);
      return undefined;
    }
    if (squadId) return undefined;

    let isCurrent = true;
    const check = () => {
      getMyProfile(userId)
        .then((profile) => {
          if (isCurrent && profile?.squadId) setSquadId(profile.squadId);
        })
        .catch(() => undefined);
    };

    check();
    const interval = setInterval(check, 3000);
    return () => {
      isCurrent = false;
      clearInterval(interval);
    };
  }, [userId, squadId]);

  const loadAll = useCallback(async () => {
    if (!squadId) return;
    try {
      const [squadResult, membersResult, feedResult, requestsResult] = await Promise.all([
        getSquad(squadId),
        listSquadMembers(squadId),
        listActivityFeed(squadId),
        listForSquad(squadId),
      ]);
      setSquad(squadResult);
      setMembers(membersResult);
      setFeed(feedResult);
      setRequests(requestsResult);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    }
  }, [squadId]);

  const refresh = useCallback(() => loadAll(), [loadAll]);

  // Initial load whenever squadId changes; clears everything on sign-out or "no squad yet".
  useEffect(() => {
    if (!squadId) {
      setSquad(null);
      setMembers([]);
      setFeed([]);
      setRequests([]);
      setIsLoading(false);
      return;
    }

    let isCurrent = true;
    setIsLoading(true);
    loadAll().finally(() => {
      if (isCurrent) setIsLoading(false);
    });
    return () => {
      isCurrent = false;
    };
  }, [squadId, loadAll]);

  // Realtime (docs/08 Step 7): any confirmation_requests or activity_feed change for my
  // squad refetches everything. A full refetch, rather than patching the one changed row,
  // is simpler and still comfortably within the ~2s the demo script needs. Cleaned up on
  // unmount/logout/squad change — never left running against a stale squad.
  useEffect(() => {
    if (!squadId) return undefined;

    const channel = supabase
      .channel(`squad-${squadId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'confirmation_requests', filter: `squad_id=eq.${squadId}` },
        () => loadAll(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'activity_feed', filter: `squad_id=eq.${squadId}` },
        () => loadAll(),
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [squadId, loadAll]);

  // Foreground re-fetch (docs/08 Step 7): catches any Realtime event missed while the app
  // was backgrounded or fully closed.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') loadAll();
    });
    return () => subscription.remove();
  }, [loadAll]);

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

  const value = useMemo<SquadContextValue>(
    () => ({ squad, members, feed, requests, isLoading, error, refresh, respondToRequest }),
    [squad, members, feed, requests, isLoading, error, refresh, respondToRequest],
  );

  return <SquadContext.Provider value={value}>{children}</SquadContext.Provider>;
}

export function useSquad(): SquadContextValue {
  const ctx = useContext(SquadContext);
  if (!ctx) throw new Error('useSquad must be used inside a <SquadProvider>.');
  return ctx;
}
