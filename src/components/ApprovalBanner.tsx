// Global approval banner (docs/03 O2): the reviewer sees "<name> asks you to confirm:
// <mission>" (tap -> Review); the requester sees "<name> approved/rejected your <mission>".
// Watches for approvals once. The focused stack scene displays the banner for 6s.
//
// This is also where docs/08 Step 7's "when the requester's phone receives 'approved', the
// requester completes the mission..." logic lives: it's the one place that already watches
// SquadContext's live `requests` AND has access to GameContext's missions/processEvent, so
// it can react the instant a request changes without either context depending on the other
// (see src/context/SquadContext.tsx's header comment). The same effect also does the "on
// app open, process any answered requests not yet handled" catch-up, silently (no banner)
// on its very first run.

import { useIsFocused, useRouter } from 'expo-router';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Text } from 'react-native';
import { AccessiblePressable } from '@/components/AccessiblePressable';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useRequestNudges } from '@/context/RequestNudgeContext';
import { useGame } from '@/context/GameContext';
import { useSquad } from '@/context/SquadContext';
import { getMissionTitle } from '@/game/missionCopy';
import type { ConfirmationRequest } from '@/repo/approvalsRepo';
import type { UserMission } from '@/repo/missionsRepo';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

const VISIBLE_MS = 6000;

type BannerPayload =
  | { kind: 'review_request'; requestId: string; requesterName: string; mission: UserMission | null }
  | { kind: 'answered'; approved: boolean; reviewerName: string; mission: UserMission | null };

const ApprovalBannerContext = createContext<ReactNode>(null);

export function ApprovalBannerProvider({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const router = useRouter();
  const { profile, missions, aiEnabled, getMissionById, completeApprovalMission, refreshMissions } = useGame();
  const { members, myRequests } = useSquad();
  const { notices, seeNudge } = useRequestNudges();
  const [hiddenNudgeIds, setHiddenNudgeIds] = useState<ReadonlySet<string>>(() => new Set());
  const visibleNudge = notices.find(({ id }) => !hiddenNudgeIds.has(id));

  function hideNudge(id: string) {
    setHiddenNudgeIds((previous) => new Set(previous).add(id));
  }

  const [storedBanner, setBanner] = useState<{ squadId: string; payload: BannerPayload } | null>(null);
  const banner = storedBanner?.squadId === profile?.squadId ? storedBanner?.payload ?? null : null;
  useEffect(() => {
    if (!visibleNudge || banner) return;
    const timer = setTimeout(() => hideNudge(visibleNudge.id), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [visibleNudge?.id, banner]);

  const prevRequestsRef = useRef<Map<string, ConfirmationRequest>>(new Map());
  const lastSquad = useRef<string | null>(null);

  useEffect(() => {
    const userId = profile?.id;
    if (!userId) return;

    const requests = myRequests.filter(({ squadId }) => squadId === profile.squadId);
    const prevMap = prevRequestsRef.current;
    const isFirstRun = lastSquad.current !== profile.squadId;

    for (const request of requests) {
      const prev = prevMap.get(request.id);

      // I'm the assigned reviewer, and this request just arrived live.
      if (!isFirstRun && !prev && request.reviewerId === userId && request.status === 'pending') {
        const requesterName = members.find((m) => m.id === request.requesterId)?.displayName?.trim() || 'A squadmate';
        getMissionById(request.userMissionId, request.squadId)
          .then((mission) => {
            setBanner({ squadId: request.squadId, payload: {
              kind: 'review_request',
              requestId: request.id,
              requesterName,
              mission,
            } });
          })
          .catch(() => undefined);
      }

      // I'm the requester, and this request just moved out of "pending". Process it
      // (complete or revert the mission) whenever that hasn't happened yet — on the very
      // first run after app open this silently catches up on anything answered while the
      // app was closed (docs/01 §5C); after that, it's the live Realtime-driven path and
      // also shows the banner.
      if (request.requesterId === userId && request.status !== 'pending' && (!prev || prev.status === 'pending')) {
        const mission = missions.find((m) => m.id === request.userMissionId);
        if (mission) {
          if (request.status === 'approved') {
            completeApprovalMission(mission, request).catch((err) => {
              if (__DEV__) console.info('[ApprovalBanner] completeApprovalMission failed:', err);
            });
          } else {
            void refreshMissions().catch(() => undefined);
          }
        }

        if (!isFirstRun) {
          const reviewerName = members.find((m) => m.id === request.reviewerId)?.displayName?.trim() || 'Your squadmate';
          setBanner({ squadId: request.squadId, payload: {
            kind: 'answered',
            approved: request.status === 'approved',
            reviewerName,
            mission: mission ?? null,
          } });
        }
      }
    }

    prevRequestsRef.current = new Map(requests.filter((request) =>
      request.requesterId !== userId || request.status === 'pending'
      || missions.some((mission) => mission.id === request.userMissionId)
    ).map((request) => [request.id, request]));
    lastSquad.current = profile.squadId;
  }, [myRequests, profile?.id, profile?.squadId, members, missions, getMissionById, completeApprovalMission, refreshMissions]);

  useEffect(() => {
    if (!banner) return undefined;
    const timer = setTimeout(() => setBanner(null), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [banner]);

  const mission = banner ? missions.find((candidate) => candidate.id === banner.mission?.id) ?? banner.mission : null;

  const showAi = aiEnabled && (mission?.userId === profile?.id
    || members.some((member) => member.id === mission?.userId && member.aiEnabled));
  const missionTitle = mission
    ? getMissionTitle(mission, showAi)
    : banner?.kind === 'review_request' ? 'a mission' : 'mission';

  function handlePress() {
    if (banner?.kind === 'review_request') {
      router.push(`/review/${banner.requestId}`);
    }
    setBanner(null);
  }

  const notice = banner ? (
    <AccessiblePressable style={styles.banner} onPress={handlePress} accessibilityRole="button">
      {banner.kind === 'review_request' ? (
        <Text style={styles.text}>
          {banner.requesterName} asks you to confirm: {missionTitle} · Review
        </Text>
      ) : (
        <Text style={styles.text}>
          {banner.reviewerName} {banner.approved ? 'approved' : 'rejected'} your {missionTitle}{' '}
          {banner.approved ? '✅' : '❌'}
        </Text>
      )}
    </AccessiblePressable>
  ) : visibleNudge ? (
    <AccessiblePressable style={styles.banner} accessibilityHint="Opens the review request" onPress={() => {
      hideNudge(visibleNudge.id);
      void seeNudge(visibleNudge.id);
      router.push(`/review/${visibleNudge.requestId}`);
    }}>
      <Text style={styles.text}>{visibleNudge.message}</Text>
    </AccessiblePressable>
  ) : null;

  return (
    <ApprovalBannerContext.Provider value={notice}>
      {children}
    </ApprovalBannerContext.Provider>
  );
}

export function ApprovalBanner({ overlay = false }: { overlay?: boolean }) {
  const styles = useStyles();
  const banner = useContext(ApprovalBannerContext);
  const isFocused = useIsFocused();
  if (!banner || !isFocused) return null;

  return overlay ? (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']} pointerEvents="box-none">
      {banner}
    </SafeAreaView>
  ) : banner;
}

const useStyles = createThemedStyles((colors) => ({
  safeArea: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  banner: {
    margin: spacing.md,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.md,
  },
  text: {
    color: colors.text,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
  },
}));
