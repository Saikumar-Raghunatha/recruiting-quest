// Nudge & Cheer: Supabase Realtime banners + an unread list, since this app's free Apple
// Personal Team can't sign the Push Notifications capability (no remote push, docs/01 §8).
//
// Independent of GameContext/SquadContext (same reasoning as SquadContext's own header
// comment: no provider-order requirement, no circular-import risk). The cheer/nudge limit
// data is scoped to whatever squad roster a caller passes into refreshLimits() — this
// context doesn't fetch its own copy of squad membership.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { useAuth } from '@/context/AuthContext';
import {
  cheerDisabledReason as pureCheerDisabledReason,
  nudgeDisabledReason as pureNudgeDisabledReason,
  type EncouragementKind,
} from '@/game/encouragements';
import { supabase } from '@/lib/supabase';
import { getMyProfile, listProfilesByIds } from '@/repo/profilesRepo';
import {
  listLastActiveLocalDates, listMyEncouragements, listSentToday, markEncouragementsRead, sendEncouragement,
  type Encouragement,
} from '@/repo/encouragementsRepo';
import { logSupabaseError } from '@/utils/devLog';
import { userFacingMessage } from '@/utils/userFacingError';

const BANNER_VISIBLE_MS = 6000;

export type EncouragementBannerPayload = { senderName: string; kind: EncouragementKind; message: string | null };

type SentCounts = Record<string, { cheer: number; nudge: number }>;

type Limits = {
  squadId: string;
  sentCounts: SentCounts;
  lastActiveDate: Record<string, string | null>;
};

type EncouragementContextValue = {
  /** The signed-in user's received cheers and nudges, newest first. */
  received: Encouragement[];
  unreadCount: number;
  isLoading: boolean;
  banner: EncouragementBannerPayload | null;
  dismissBanner: () => void;
  /** Marks every currently-unread received row read (the Encouragements list calls this on open). */
  markAllRead: () => Promise<void>;
  /** A sender's display name for a received row, or a generic fallback while it loads. */
  senderName: (senderId: string) => string;
  /** Call whenever the visible squad roster loads or changes, so the buttons below reflect it. */
  refreshLimits: (squadId: string, memberIds: string[]) => Promise<void>;
  cheerDisabledReason: (receiverId: string) => string | null;
  nudgeDisabledReason: (receiverId: string) => string | null;
  send: (squadId: string, receiverId: string, kind: EncouragementKind, message?: string | null) => Promise<void>;
  error: string | null;
};

const EncouragementContext = createContext<EncouragementContextValue | undefined>(undefined);

function removeChannel(channel: ReturnType<typeof supabase.channel>) {
  void supabase.removeChannel(channel).catch((err) => logSupabaseError('Realtime cleanup', err));
}

export function EncouragementProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;

  const [received, setReceived] = useState<Encouragement[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [banner, setBanner] = useState<EncouragementBannerPayload | null>(null);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [senderNames, setSenderNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const receivedIds = useRef<Set<string>>(new Set());
  const hasLoadedOnce = useRef(false);
  const fetchedSenderIds = useRef<Set<string>>(new Set());

  const refreshReceived = useCallback(async () => {
    if (!userId) return;
    try {
      const rows = await listMyEncouragements(userId);
      if (hasLoadedOnce.current) {
        const newest = rows.find((row) => !receivedIds.current.has(row.id));
        if (newest) {
          let senderName = 'A squadmate';
          try {
            const sender = await getMyProfile(newest.senderId);
            if (sender?.displayName?.trim()) senderName = sender.displayName.trim();
          } catch {
            // Falls back to the generic name — the banner still shows, just without a name.
          }
          setBanner({ senderName, kind: newest.kind, message: newest.message });
        }
      }
      receivedIds.current = new Set(rows.map((row) => row.id));
      hasLoadedOnce.current = true;
      setReceived(rows);
      setError(null);
    } catch (err) {
      setError(userFacingMessage(err, 'Could not load your encouragements.'));
    } finally {
      setIsLoading(false);
    }
  }, [userId]);

  // Fetches each new sender's display name once, for the Encouragements list — same
  // fetch-once-by-id pattern Squad uses for pending review mission titles.
  useEffect(() => {
    const unknownIds = Array.from(new Set(received.map((row) => row.senderId)))
      .filter((id) => !fetchedSenderIds.current.has(id));
    if (unknownIds.length === 0) return;
    unknownIds.forEach((id) => fetchedSenderIds.current.add(id));

    listProfilesByIds(unknownIds)
      .then((profiles) => {
        setSenderNames((prev) => {
          const next = { ...prev };
          for (const id of unknownIds) {
            next[id] = profiles.find((profile) => profile.id === id)?.displayName?.trim() || 'A squadmate';
          }
          return next;
        });
      })
      .catch(() => {
        unknownIds.forEach((id) => fetchedSenderIds.current.delete(id)); // allow a retry later
      });
  }, [received]);

  // Reset everything on sign-out / a different account signing in on this device.
  useEffect(() => {
    receivedIds.current = new Set();
    hasLoadedOnce.current = false;
    fetchedSenderIds.current = new Set();
    setReceived([]);
    setIsLoading(Boolean(userId));
    setBanner(null);
    setLimits(null);
    setSenderNames({});
    setError(null);
  }, [userId]);

  useEffect(() => {
    void refreshReceived();
  }, [refreshReceived]);

  useEffect(() => {
    if (!userId) return undefined;
    const channel = supabase
      .channel(`my-encouragements-${userId}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'squad_encouragements', filter: `receiver_id=eq.${userId}` },
        () => void refreshReceived())
      .subscribe();
    return () => removeChannel(channel);
  }, [userId, refreshReceived]);

  useEffect(() => {
    if (!banner) return undefined;
    const timer = setTimeout(() => setBanner(null), BANNER_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [banner]);

  const dismissBanner = useCallback(() => setBanner(null), []);

  const senderName = useCallback((senderId: string) => senderNames[senderId] ?? 'A squadmate', [senderNames]);

  const markAllRead = useCallback(async () => {
    if (!userId) return;
    const unreadIds = received.filter((row) => row.readAt === null).map((row) => row.id);
    if (unreadIds.length === 0) return;
    try {
      await markEncouragementsRead(unreadIds);
      const now = new Date().toISOString();
      setReceived((prev) => prev.map((row) => unreadIds.includes(row.id) ? { ...row, readAt: now } : row));
    } catch (err) {
      setError(userFacingMessage(err, 'Could not mark those as read.'));
    }
  }, [userId, received]);

  const refreshLimits = useCallback(async (squadId: string, memberIds: string[]) => {
    if (!userId) return;
    const others = memberIds.filter((id) => id !== userId);
    try {
      const [sentToday, lastActiveDate] = await Promise.all([
        listSentToday(userId, others),
        listLastActiveLocalDates(others),
      ]);
      const sentCounts: SentCounts = {};
      for (const id of others) sentCounts[id] = { cheer: 0, nudge: 0 };
      for (const { receiverId, kind } of sentToday) sentCounts[receiverId][kind] += 1;
      setLimits({ squadId, sentCounts, lastActiveDate });
    } catch (err) {
      setError(userFacingMessage(err, 'Could not check cheer and nudge limits.'));
    }
  }, [userId]);

  const cheerDisabledReason = useCallback((receiverId: string) =>
    pureCheerDisabledReason(limits?.sentCounts[receiverId]?.cheer ?? 0), [limits]);

  const nudgeDisabledReason = useCallback((receiverId: string) =>
    pureNudgeDisabledReason({
      receiverLastActiveDate: limits?.lastActiveDate[receiverId] ?? null,
      alreadyNudgedToday: (limits?.sentCounts[receiverId]?.nudge ?? 0) > 0,
    }), [limits]);

  const send = useCallback(async (
    squadId: string, receiverId: string, kind: EncouragementKind, message: string | null = null,
  ) => {
    await sendEncouragement(squadId, receiverId, kind, message);
    setLimits((prev) => prev && prev.squadId === squadId ? {
      ...prev,
      sentCounts: {
        ...prev.sentCounts,
        [receiverId]: {
          cheer: prev.sentCounts[receiverId]?.cheer ?? 0,
          nudge: prev.sentCounts[receiverId]?.nudge ?? 0,
          [kind]: (prev.sentCounts[receiverId]?.[kind] ?? 0) + 1,
        },
      },
    } : prev);
  }, []);

  const value: EncouragementContextValue = {
    received,
    unreadCount: received.filter((row) => row.readAt === null).length,
    isLoading,
    banner,
    dismissBanner,
    markAllRead,
    senderName,
    refreshLimits,
    cheerDisabledReason,
    nudgeDisabledReason,
    send,
    error,
  };

  return <EncouragementContext.Provider value={value}>{children}</EncouragementContext.Provider>;
}

export function useEncouragements(): EncouragementContextValue {
  const ctx = useContext(EncouragementContext);
  if (!ctx) throw new Error('useEncouragements must be used inside an <EncouragementProvider>.');
  return ctx;
}
