// Journey tab: the daily greeting, follow-up nudge, recommended missions, and stage map.

import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Alert, AppState, ScrollView, Text, View } from 'react-native';
import { AccessiblePressable } from '@/components/AccessiblePressable';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { FirstApplicationCard } from '@/components/FirstApplicationCard';
import { FollowUpNudgeCard } from '@/components/FollowUpNudgeCard';
import { HeaderBar } from '@/components/HeaderBar';
import { StageIsland } from '@/components/StageIsland';
import { useFollowUps } from '@/context/FollowUpContext';
import { useGame } from '@/context/GameContext';
import { STAGES } from '@/game/catalog';
import { getJourneyFollowUps } from '@/game/followUp';
import { getMissionTitle } from '@/game/missionCopy';
import { stageUnlockRequirement } from '@/game/stageUnlocks';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';

export default function JourneyScreen() {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const router = useRouter();
  const { followUpNudge } = useLocalSearchParams<{ followUpNudge?: string }>();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const { journeyReminders: reminders, enabled: followUpsEnabled, refreshSavedChats } = useFollowUps();
  const [followUpNow, setFollowUpNow] = useState(Date.now);
  const { due } = getJourneyFollowUps(reminders, followUpsEnabled, followUpNow);
  const oldestFollowUp = due[0];
  const followUpSnapshot = useRef({ reminders, followUpsEnabled });
  useLayoutEffect(() => {
    followUpSnapshot.current = { reminders, followUpsEnabled };
  }, [followUpsEnabled, reminders]);
  const {
    profile, missions, stageUnlockCounts, stageUnlockNotice, takeStageUnlockNotice,
    aiEnabled, isLoading, error, refreshMissions, runRecommendationEngine,
  } = useGame();
  const [isRefreshing, setIsRefreshing] = useState(true);

  useFocusEffect(useCallback(() => {
    if (!stageUnlockNotice) return;
    const message = takeStageUnlockNotice();
    if (message) Alert.alert('Stage unlocked', message);
  }, [stageUnlockNotice, takeStageUnlockNotice]));

  useFocusEffect(useCallback(() => {
    if (!followUpsEnabled || reminders.length === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function refreshClock() {
      clearTimeout(timer);
      const now = Date.now();
      setFollowUpNow(now);
      const current = getJourneyFollowUps(reminders, followUpsEnabled, now);
      if (current.nextAt !== null) {
        timer = setTimeout(refreshClock, Math.min(current.nextAt - now, 2_147_483_647));
      }
    }

    refreshClock();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshClock();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [followUpsEnabled, reminders]));

  useFocusEffect(useCallback(() => {
    function revealNudge() {
      const snapshot = followUpSnapshot.current;
      if (getJourneyFollowUps(snapshot.reminders, snapshot.followUpsEnabled, Date.now()).due.length > 0) {
        scroll.current?.scrollTo({ y: 0, animated: false });
      }
    }

    revealNudge();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') revealNudge();
    });
    return () => subscription.remove();
  }, [followUpNudge]));

  useFocusEffect(useCallback(() => {
    if (followUpsEnabled) void refreshSavedChats();
  }, [followUpsEnabled, refreshSavedChats]));

  // Refetch every time this tab gains focus — Mission detail completes missions and can
  // unlock a stage, and this is the simplest way to see that without duplicating state.
  // Also re-runs the mission engine directly (not just a plain refetch): a fire-and-forget
  // engine call from the Log tab (app/log-entry.tsx) can still be in flight when Expo
  // Router navigates back here, so this is the guaranteed "catch up" pass docs/04 §5's
  // "any log entry added, edited or deleted" trigger needs.
  useFocusEffect(
    useCallback(() => {
      let current = true;
      setIsRefreshing(true);
      void refreshMissions().then(() => { if (current) setIsRefreshing(false); });
      void runRecommendationEngine();
      return () => { current = false; };
    }, [refreshMissions, runRecommendationEngine]),
  );

  // Shown only when the engine has suggestions (docs/03 #6) — any non-completed
  // recommended mission, including one already pending_approval.
  const recommendedMissions = missions.filter(
    (mission) => mission.source === 'recommended' && mission.status !== 'completed',
  );
  const isInitialLoad = isLoading || (isRefreshing && missions.length === 0);
  const showFirstApplication = !isInitialLoad && !error && profile?.xpTotal === 0
    && missions.length > 0 && !missions.some((mission) => mission.status === 'completed');

  const todayMission = missions.find((mission) => mission.status === 'available');
  const hour = new Date().getHours();
  const timeOfDay = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
  const firstName = profile?.displayName?.trim().split(/\s+/)[0];
  const greeting = `Good ${timeOfDay}${firstName ? `, ${firstName}` : ''}`;
  const motivation = due.length === 1
    ? "One follow-up today. You've got this."
    : `${due.length} follow-ups today. One note at a time.`;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScrollView ref={scroll} contentContainerStyle={styles.content}>
        <View style={styles.intro}>
          <Text accessibilityRole="header" style={styles.title}>{greeting}</Text>
          {oldestFollowUp ? <Text style={styles.motivation}>{motivation}</Text> : null}
          <HeaderBar onJourney hasApplicationHero={showFirstApplication} />
        </View>

        {oldestFollowUp ? (
          <FollowUpNudgeCard squadId={profile?.squadId ?? ''} key={`${profile?.squadId}:${oldestFollowUp.chatId}:${oldestFollowUp.at}`}
            reminder={oldestFollowUp} more={due.length - 1}
            onDraft={() => router.push({ pathname: '/log-entry',
              params: { kind: 'coffee_chat', id: oldestFollowUp.chatId, reminder: '1' } })}
            onMore={() => router.navigate({ pathname: '/(tabs)/log', params: { focusFollowUps: String(Date.now()) } })} />
        ) : null}

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {isInitialLoad ? <ActivityIndicator color={colors.textMuted} /> : null}
        {!isInitialLoad && !error && missions.length === 0 ? (
          <Card><Text style={styles.empty}>Your missions will show up here when they’re ready.</Text></Card>
        ) : null}
        {showFirstApplication ? <FirstApplicationCard isTodaysMission /> : null}
        {!isInitialLoad && !error && !showFirstApplication && todayMission ? (
          <Card>
            <Text style={styles.kicker}>Today’s mission</Text>
            <Text accessibilityRole="header" style={styles.sectionTitle}>{getMissionTitle(todayMission, aiEnabled)}</Text>
            <Button label="Open mission" onPress={() => router.push(`/mission/${todayMission.id}`)} />
          </Card>
        ) : null}

        {!isLoading && recommendedMissions.length > 0 ? (
          <View style={styles.recommendedSection}>
            <Text style={styles.sectionTitle}>Recommended for you</Text>
            {recommendedMissions.map((mission) => (
              <AccessiblePressable key={mission.id} onPress={() => router.push(`/mission/${mission.id}`)}>
                <Card style={styles.recommendedCard}>
                  <Text style={styles.recommendedTitle}>{getMissionTitle(mission, aiEnabled)}</Text>
                  {mission.reason ? <Text style={styles.recommendedReason}>{mission.reason}</Text> : null}
                </Card>
              </AccessiblePressable>
            ))}
          </View>
        ) : null}

        {!isInitialLoad && missions.length > 0
          ? STAGES.map((stage) => (
              <StageIsland
                key={stage.id}
                stage={stage}
                missions={missions.filter((mission) => mission.stage === stage.id && mission.source === 'base')}
                aiEnabled={aiEnabled}
                lockedReason={stageUnlockRequirement(stage.id, missions, stageUnlockCounts)}
                onPressMission={(missionId) => router.push(`/mission/${missionId}`)}
              />
            ))
          : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = createThemedStyles((colors) => ({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    gap: spacing.xl,
    padding: spacing.xl,
  },
  intro: { gap: spacing.xs },
  motivation: { color: colors.textMuted, fontSize: fontSizes.md },
  kicker: { color: colors.textMuted, fontSize: fontSizes.sm, fontWeight: fontWeights.semibold },
  title: {
    color: colors.text,
    fontSize: fontSizes.display,
    fontWeight: fontWeights.bold,
  },
  error: {
    color: colors.danger,
    fontSize: fontSizes.sm,
  },
  empty: { color: colors.textMuted, fontSize: fontSizes.sm },
  recommendedSection: {
    gap: spacing.sm,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.bold,
  },
  recommendedCard: {
    gap: spacing.xs,
  },
  recommendedTitle: {
    color: colors.text,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.semibold,
  },
  recommendedReason: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
}));
