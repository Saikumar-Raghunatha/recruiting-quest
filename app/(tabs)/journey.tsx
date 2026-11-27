// Journey tab (home): the 5-stage journey map — stage islands with mission nodes, tap to
// open Mission detail (docs/03 #6). The header bar and "Recommended for you" section come
// later (Step 6, Step 8).

import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { StageIsland } from '@/components/StageIsland';
import { useAuth } from '@/context/AuthContext';
import { STAGES } from '@/game/catalog';
import { listMyMissions, type UserMission } from '@/repo/missionsRepo';
import { colors, fontSizes, fontWeights, spacing } from '@/theme';

export default function JourneyScreen() {
  const { session } = useAuth();
  const router = useRouter();
  const [missions, setMissions] = useState<UserMission[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Refetch every time this tab gains focus — Mission detail completes missions and can
  // unlock a stage, and this is the simplest way to see that without a shared context yet.
  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      let isCurrent = true;

      listMyMissions(session.user.id)
        .then((result) => {
          if (isCurrent) {
            setMissions(result);
            setError(null);
          }
        })
        .catch((err) => {
          if (isCurrent) setError(err instanceof Error ? err.message : 'Something went wrong.');
        });

      return () => {
        isCurrent = false;
      };
    }, [session]),
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Your journey</Text>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!missions && !error ? <ActivityIndicator color={colors.accent} /> : null}

        {missions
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
