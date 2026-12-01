// Shared job leads: a squad's board of job leads, "I'm interested" toggles, and referrals
// (docs/03 Squad tab, docs/04 §4 REC_GET_REFERRALS). Independent of SquadContext/GameContext
// (same reasoning as SquadContext's own header comment: no provider-order requirement, no
// circular-import risk) — the Squad screen passes the active squad id it already has from
// useSquad() instead of this context fetching its own copy.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { useAuth } from '@/context/AuthContext';
import { useGame } from '@/context/GameContext';
import { supabase } from '@/lib/supabase';
import { getMyProfile } from '@/repo/profilesRepo';
import {
  deleteLead, getLead, listLeadInterests, listLeadReferrals, listMyReceivedReferrals, listSquadLeads,
  markReferralSent, setInterested, shareLead,
  type NewLeadInput, type SquadLead,
} from '@/repo/leadsRepo';
import { logSupabaseError } from '@/utils/devLog';
import { userFacingMessage } from '@/utils/userFacingError';

const BANNER_VISIBLE_MS = 6000;

/** One lead plus the signed-in user's view of it — aggregate counts for everyone, the full
 * interested-member list only for the lead's own poster (docs/03 Squad tab item 3). */
export type LeadWithDetails = SquadLead & {
  interestedCount: number;
  iAmInterested: boolean;
  interestedMembers: { memberId: string; referred: boolean }[];
};

export type ReferralBannerPayload = { senderName: string; company: string };

type LeadsContextValue = {
  leads: LeadWithDetails[];
  isLoading: boolean;
  error: string | null;
  refresh: (squadId: string) => Promise<void>;
  share: (squadId: string, input: NewLeadInput) => Promise<void>;
  remove: (leadId: string) => Promise<void>;
  toggleInterest: (leadId: string, interested: boolean) => Promise<void>;
  markReferral: (leadId: string, memberId: string) => Promise<void>;
  myReferralsReceivedCount: number;
  banner: ReferralBannerPayload | null;
  dismissBanner: () => void;
};

const LeadsContext = createContext<LeadsContextValue | undefined>(undefined);

function removeChannel(channel: ReturnType<typeof supabase.channel>) {
  void supabase.removeChannel(channel).catch((err) => logSupabaseError('Realtime cleanup', err));
}

export function LeadsProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const { recomputeReferralMission } = useGame();

  const [squadId, setSquadId] = useState<string | null>(null);
  const [leads, setLeads] = useState<LeadWithDetails[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [myReferralsReceivedCount, setMyReferralsReceivedCount] = useState(0);
  const [banner, setBanner] = useState<ReferralBannerPayload | null>(null);
  const referralIds = useRef<Set<string>>(new Set());
  const hasLoadedReferralsOnce = useRef(false);

  const refresh = useCallback(async (targetSquadId: string) => {
    setSquadId(targetSquadId);
    setIsLoading(true);
    try {
      const rawLeads = await listSquadLeads(targetSquadId);
      const leadIds = rawLeads.map((lead) => lead.id);
      const [interests, referrals] = await Promise.all([listLeadInterests(leadIds), listLeadReferrals(leadIds)]);
      const referredPairs = new Set(referrals.map((referral) => `${referral.leadId}:${referral.memberId}`));

      setLeads(rawLeads.map((lead) => {
        const leadInterests = interests.filter((interest) => interest.leadId === lead.id);
        return {
          ...lead,
          interestedCount: leadInterests.length,
          iAmInterested: leadInterests.some((interest) => interest.memberId === userId),
          interestedMembers: lead.posterId === userId
            ? leadInterests.map((interest) => ({
                memberId: interest.memberId,
                referred: referredPairs.has(`${lead.id}:${interest.memberId}`),
              }))
            : [],
        };
      }));
      setError(null);
    } catch (err) {
      setError(userFacingMessage(err, 'Could not load squad leads. Pull down to try again.'));
    } finally {
      setIsLoading(false);
    }
    void recomputeReferralMission();
  }, [userId, recomputeReferralMission]);

  const refreshMyReferrals = useCallback(async () => {
    if (!userId) return;
    try {
      const referrals = await listMyReceivedReferrals(userId);
      if (hasLoadedReferralsOnce.current) {
        const newest = referrals.find((referral) => !referralIds.current.has(referral.id));
        if (newest) {
          let senderName = 'A squadmate';
          let company = 'a lead';
          try {
            const [poster, lead] = await Promise.all([getMyProfile(newest.posterId), getLead(newest.leadId)]);
            if (poster?.displayName?.trim()) senderName = poster.displayName.trim();
            if (lead?.company) company = lead.company;
          } catch {
            // Falls back to the generic text — the banner still shows.
          }
          setBanner({ senderName, company });
        }
      }
      referralIds.current = new Set(referrals.map((referral) => referral.id));
      hasLoadedReferralsOnce.current = true;
      setMyReferralsReceivedCount(referrals.length);
    } catch (err) {
      logSupabaseError('LeadsContext.refreshMyReferrals', err);
    }
  }, [userId]);

  // Reset on sign-out / a different account signing in on this device.
  useEffect(() => {
    referralIds.current = new Set();
    hasLoadedReferralsOnce.current = false;
    setLeads([]);
    setSquadId(null);
    setMyReferralsReceivedCount(0);
    setBanner(null);
    setError(null);
  }, [userId]);

  useEffect(() => {
    void refreshMyReferrals();
  }, [refreshMyReferrals]);

  useEffect(() => {
    if (!banner) return undefined;
    const timer = setTimeout(() => setBanner(null), BANNER_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [banner]);

  // My own received referrals, wherever they come from — always watchable by member_id.
  useEffect(() => {
    if (!userId) return undefined;
    const channel = supabase
      .channel(`my-referrals-${userId}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'lead_referrals', filter: `member_id=eq.${userId}` },
        () => void refreshMyReferrals())
      .subscribe();
    return () => removeChannel(channel);
  }, [userId, refreshMyReferrals]);

  // The active squad's leads. lead_interests/lead_referrals have no squad_id column to
  // filter by, so this channel watches them unfiltered and just re-reads (RLS-scoped, so
  // nothing leaks) — acceptable at this app's classroom scale, same tradeoff SquadContext
  // already documents for its 100-member Realtime filter limit.
  useEffect(() => {
    if (!squadId) return undefined;
    const channel = supabase
      .channel(`squad-leads-${squadId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'squad_leads', filter: `squad_id=eq.${squadId}` },
        () => void refresh(squadId))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lead_interests' }, () => void refresh(squadId))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lead_referrals' }, () => void refresh(squadId))
      .subscribe();
    return () => removeChannel(channel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [squadId]);

  const dismissBanner = useCallback(() => setBanner(null), []);

  const share = useCallback(async (targetSquadId: string, input: NewLeadInput) => {
    if (!userId) throw new Error('You need to be signed in to do this.');
    await shareLead(targetSquadId, userId, input);
    await refresh(targetSquadId);
  }, [userId, refresh]);

  const remove = useCallback(async (leadId: string) => {
    await deleteLead(leadId);
    if (squadId) await refresh(squadId);
  }, [squadId, refresh]);

  const toggleInterest = useCallback(async (leadId: string, interested: boolean) => {
    if (!userId) throw new Error('You need to be signed in to do this.');
    await setInterested(leadId, userId, interested);
    if (squadId) await refresh(squadId);
  }, [userId, squadId, refresh]);

  const markReferral = useCallback(async (leadId: string, memberId: string) => {
    await markReferralSent(leadId, memberId);
    if (squadId) await refresh(squadId);
  }, [squadId, refresh]);

  const value: LeadsContextValue = {
    leads, isLoading, error, refresh, share, remove, toggleInterest, markReferral,
    myReferralsReceivedCount, banner, dismissBanner,
  };

  return <LeadsContext.Provider value={value}>{children}</LeadsContext.Provider>;
}

export function useLeads(): LeadsContextValue {
  const ctx = useContext(LeadsContext);
  if (!ctx) throw new Error('useLeads must be used inside a <LeadsProvider>.');
  return ctx;
}
