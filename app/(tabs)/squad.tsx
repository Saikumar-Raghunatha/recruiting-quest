// Squad tab (docs/03 #8, docs/08 Step 7): pending reviews assigned to me, and the squad's
// live activity feed (newest first, relative times). Realtime (SquadContext) keeps both
// fresh; pull-to-refresh is the manual backup for any missed event.

import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HeaderBar } from '@/components/HeaderBar';
import { useGame } from '@/context/GameContext';
import { useSquad } from '@/context/SquadContext';
import { getMissionTitle } from '@/game/missionCopy';
import type { UserMission } from '@/repo/missionsRepo';
import { colors, fontSizes, fontWeights, radii, spacing } from '@/theme';

function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function SquadScreen() {
  const router = useRouter();
  const { profile, aiEnabled, getMissionById } = useGame();
  const { squad, members, feed, requests, isLoading, error, refresh } = useSquad();

  const [reviewMissions, setReviewMissions] = useState<Record<string, UserMission>>({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const fetchedTitleIdsRef = useRef<Set<string>>(new Set());

  const myId = profile?.id;
  const pendingReviews = requests
    .filter((request) => request.reviewerId === myId && request.status === 'pending')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  useEffect(() => {
    const toFetch = pendingReviews.filter((request) => !fetchedTitleIdsRef.current.has(request.userMissionId));
    if (toFetch.length === 0) return;
    toFetch.forEach((request) => fetchedTitleIdsRef.current.add(request.userMissionId));

    Promise.all(toFetch.map((request) => getMissionById(request.userMissionId)))
      .then((results) => {
        setReviewMissions((prev) => {
          const next = { ...prev };
          results.forEach((mission, i) => {
            if (mission) next[toFetch[i].userMissionId] = mission;
          });
          return next;
        });
      })
      .catch(() => undefined);
  }, [pendingReviews, getMissionById]);

  function requesterName(requesterId: string): string {
    return members.find((member) => member.id === requesterId)?.displayName?.trim() || 'A squadmate';
  }

  function reviewTitle(missionId: string, requesterId: string): string {
    const mission = reviewMissions[missionId];
    const requester = members.find((member) => member.id === requesterId);
    return mission ? getMissionTitle(mission, aiEnabled && requester?.aiEnabled === true) : '…';
  }

  async function handleRefresh() {
    setIsRefreshing(true);
    try {
      await refresh();
    } finally {
      setIsRefreshing(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <HeaderBar />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} tintColor={colors.accent} />
        }>
        {isLoading ? <ActivityIndicator color={colors.accent} /> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}

        {squad ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{squad.name}</Text>
            <Text style={styles.cardSubtitle}>
              Invite code {squad.inviteCode} · {members.length}/{squad.maxSize} members
            </Text>
          </View>
        ) : null}

        <Text style={styles.sectionLabel}>Pending reviews for you</Text>
        {pendingReviews.length === 0 ? (
          <Text style={styles.empty}>Nothing waiting on you right now.</Text>
        ) : (
          pendingReviews.map((request) => (
            <Pressable key={request.id} style={styles.row} onPress={() => router.push(`/review/${request.id}`)}>
              <Text style={styles.rowTitle}>
                {requesterName(request.requesterId)} · {reviewTitle(request.userMissionId, request.requesterId)}
              </Text>
              <Text style={styles.rowAction}>Review</Text>
            </Pressable>
          ))
        )}

        <Text style={styles.sectionLabel}>Activity</Text>
        {feed.length === 0 ? (
          <Text style={styles.empty}>No activity yet.</Text>
        ) : (
          feed.map((item) => (
            <View key={item.id} style={styles.feedRow}>
              <Text style={styles.feedMessage}>{item.message}</Text>
              <Text style={styles.feedTime}>{timeAgo(item.createdAt)}</Text>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    gap: spacing.md,
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  error: {
    color: colors.danger,
    fontSize: fontSizes.sm,
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  cardTitle: {
    color: colors.text,
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.bold,
  },
  cardSubtitle: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
  sectionLabel: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
    marginTop: spacing.md,
  },
  empty: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accent,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  rowTitle: {
    color: colors.text,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
    flex: 1,
  },
  rowAction: {
    color: colors.accentSoft,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.bold,
  },
  feedRow: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  feedMessage: {
    color: colors.text,
    fontSize: fontSizes.sm,
  },
  feedTime: {
    color: colors.textFaint,
    fontSize: fontSizes.xs,
  },
});
