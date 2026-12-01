// Syncs private request nudges for the signed-in user’s selected squad.

import { createContext, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/context/AuthContext';
import { useFollowUps } from '@/context/FollowUpContext';
import { useGame } from '@/context/GameContext';
import { useSquad } from '@/context/SquadContext';
import { supabase } from '@/lib/supabase';
import { listRequestNudges, seeRequestNudge, sendRequestNudge } from '@/repo/requestNudgesRepo';
import { syncRequestNudgePush } from '@/reminders/requestNudgePush';
import { logSupabaseError } from '@/utils/devLog';
import { userFacingMessage } from '@/utils/userFacingError';

type Nudges = Awaited<ReturnType<typeof listRequestNudges>>;
type NudgeContext = Nudges & {
  ready: boolean;
  error: string | null;
  refreshNudges: () => Promise<void>;
  sendNudge: (requestId: string) => Promise<void>;
  seeNudge: (noticeId: string) => Promise<void>;
};

const RequestNudgesContext = createContext<NudgeContext | null>(null);

export function RequestNudgeProvider({ children }: { children: ReactNode }) {
  const userId = useAuth().session?.user.id;
  const { profile } = useGame();
  const { myRequests } = useSquad();
  const { enabled, permission } = useFollowUps();
  const squadId = profile?.id === userId ? profile?.squadId : null;
  const scope = userId && squadId ? `${userId}:${squadId}` : null;
  const [cache, setCache] = useState<{ scope: string; data: Nudges }>();
  const [failure, setFailure] = useState<{ scope: string; message: string }>();
  const readVersion = useRef(0);
  const currentScope = useRef(scope);
  useLayoutEffect(() => { currentScope.current = scope; }, [scope]);

  const refreshNudges = useCallback(async () => {
    if (!squadId || !scope || currentScope.current !== scope) return;
    const version = ++readVersion.current;
    try {
      const data = await listRequestNudges(squadId);
      if (version === readVersion.current && currentScope.current === scope) {
        setCache({ scope, data });
        setFailure(undefined);
      }
    } catch (error) {
      if (version === readVersion.current && currentScope.current === scope) setFailure({
        scope, message: userFacingMessage(error, 'Could not load request nudges. Pull down to try again.'),
      });
    }
  }, [scope, squadId]);

  useEffect(() => {
    if (!userId || !squadId) return;
    void refreshNudges();
    const channel = supabase.channel(`request-nudges:${scope}`)
      .on('postgres_changes', { schema: 'public', table: 'request_nudge_state', event: '*', filter: `requester_id=eq.${userId}` },
        () => void refreshNudges())
      .on('postgres_changes', { schema: 'public', table: 'request_nudge_notices', event: '*', filter: `reviewer_id=eq.${userId}` },
        () => void refreshNudges())
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void refreshNudges();
      });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshNudges();
    });
    return () => {
      readVersion.current += 1;
      appState.remove();
      void supabase.removeChannel(channel).catch(() => undefined);
    };
  }, [refreshNudges, scope, squadId, userId]);

  // Refresh after answers and removals so the unread inbox follows the pending requests.
  const refreshForRequests = useEffectEvent(() => { void refreshNudges(); });
  useEffect(() => { refreshForRequests(); }, [myRequests]);

  useEffect(() => {
    if (!userId || (enabled && permission === 'unknown')) return;
    let current = true;
    const update = () => {
      void syncRequestNudgePush(userId, enabled && permission === 'allowed', () => current)
        .catch(() => { if (__DEV__) console.info('Could not sync push registration for request nudges.'); });
    };
    update();
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') update(); });
    return () => { current = false; appState.remove(); };
  }, [enabled, permission, userId]);

  async function sendNudge(requestId: string) {
    if (!scope || !squadId || currentScope.current !== scope) return;
    const state = await sendRequestNudge(requestId, squadId);
    if (currentScope.current !== scope) return;
    setCache((previous) => previous?.scope === scope ? {
      scope,
      data: { ...previous.data, states: { ...previous.data.states, [requestId]: state } },
    } : previous);
    void refreshNudges();
  }

  async function seeNudge(noticeId: string) {
    setCache((previous) => previous && previous.scope === scope ? {
      ...previous, data: { ...previous.data, notices: previous.data.notices.filter(({ id }) => id !== noticeId) },
    } : previous);
    try {
      await seeRequestNudge(noticeId);
    } catch (error) {
      logSupabaseError('Mark request nudge as seen', error);
      void refreshNudges();
    }
  }

  const data = cache?.scope === scope ? cache?.data : undefined;
  const pendingReviews = new Set(myRequests.filter((request) => request.squadId === squadId
    && request.reviewerId === userId && request.status === 'pending').map(({ id }) => id));

  return (
    <RequestNudgesContext.Provider value={{
      states: data?.states ?? {},
      notices: data?.notices.filter((notice) => pendingReviews.has(notice.requestId)) ?? [],
      ready: Boolean(data), error: failure?.scope === scope ? failure?.message ?? null : null,
      refreshNudges, sendNudge, seeNudge,
    }}>
      {children}
    </RequestNudgesContext.Provider>
  );
}

export function useRequestNudges() {
  const value = useContext(RequestNudgesContext);
  if (!value) throw new Error('useRequestNudges must be used inside RequestNudgeProvider.');
  return value;
}
