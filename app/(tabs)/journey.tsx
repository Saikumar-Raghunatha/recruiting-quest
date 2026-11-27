// Journey tab (home): the header bar, then the 5-stage journey map — stage islands with
// mission nodes, tap to open Mission detail (docs/03 #6). The "Recommended for you"
// section comes later (Step 8).

import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HeaderBar } from '@/components/HeaderBar';
import { StageIsland } from '@/components/StageIsland';
import { useGame } from '@/context/GameContext';
import { STAGES } from '@/game/catalog';
import { colors, fontSizes, fontWeights, spacing } from '@/theme';

export default function JourneyScreen() {
  const router = useRouter();
  const { missions, isLoading, error, refreshMissions } = useGame();

  // Refetch every time this tab gains focus — Mission detail completes missions and can
  // unlock a stage, and this is the simplest way to see that without duplicating state.
  useFocusEffect(
    useCallback(() => {
      refreshMissions();
    }, [refreshMissions]),
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <HeaderBar />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Your journey</Text>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {isLoading ? <ActivityIndicator color={colors.accent} /> : null}

        {!isLoading
          ? STAGES.map((stage) => (
              <StageIsland
                key={stage.id}
                stage={stage}
                missions={missions.filter((mission) => mission.stage === stage.id && mission.source === 'base')}
                onPressMission={(missionId) => router.push(`/mission/${missionId}`)}
              />
            ))
          : null}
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
    gap: spacing.lg,
    padding: spacing.xl,
  },
  title: {
    color: colors.text,
    fontSize: fontSizes.xxl,
    fontWeight: fontWeights.bold,
  },
  error: {
    color: colors.danger,
    fontSize: fontSizes.sm,
  },
});
