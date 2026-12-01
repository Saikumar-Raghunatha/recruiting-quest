// Me tab: the header bar, basic profile info (docs/03 #10), a badges grid (earned in
// color, unearned grey with the name hidden), and a Dev tools section shown only when
// EXPO_PUBLIC_DEV_TOOLS=true (AGENTS.md §7). The gear opens Settings.

import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { AccessiblePressable } from '@/components/AccessiblePressable';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { HeaderBar } from '@/components/HeaderBar';
import { config } from '@/config';
import { useAuth } from '@/context/AuthContext';
import { useGame } from '@/context/GameContext';
import { BADGES } from '@/game/catalog';
import { listMyBadgeKeys } from '@/repo/badgesRepo';
import { createTestApplications } from '@/repo/logsRepo';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import { daysUntil, parseLocalDateString } from '@/utils/dates';
import { userFacingMessage } from '@/utils/userFacingError';

function formatTargetDate(dateString: string): string {
  return parseLocalDateString(dateString).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function MeScreen() {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const router = useRouter();
  const { session } = useAuth();
  const {
    profile,
    isLoading,
    error,
    refreshProfile,
    unlockAllStages,
    recomputeLogCountMissions,
    processEvent,
    runRecommendationEngine,
  } = useGame();

  const squadId = profile?.squadId;
  const [badges, setBadges] = useState<{ squadId: string; userId: string; keys: string[] } | null>(null);
  const earnedBadgeKeys = badges?.squadId === squadId && badges?.userId === session?.user.id ? badges?.keys ?? null : null;
  const [badgeError, setBadgeError] = useState<string | null>(null);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [isAddingTestApps, setIsAddingTestApps] = useState(false);
  const [devToolsMessage, setDevToolsMessage] = useState<string | null>(null);

  // XP is synced after badges are saved. Reload the grid if a reward lands while Me is open.
  useFocusEffect(
    useCallback(() => {
      void refreshProfile();
      if (!session || !squadId) return;
      let current = true;
      setBadgeError(null);
      void listMyBadgeKeys(session.user.id, squadId)
        .then((keys) => { if (current) setBadges({ squadId, userId: session.user.id, keys }); })
        .catch((error) => {
          if (current) setBadgeError(userFacingMessage(error, 'Could not load your badges. Try again.'));
        });
      return () => { current = false; };
    }, [refreshProfile, session?.user.id, squadId, profile?.xpTotal]),
  );

  async function handleUnlockAllStages() {
    setDevToolsMessage(null);
    setIsUnlocking(true);
    try {
      await unlockAllStages();
      setDevToolsMessage('All stages unlocked.');
    } catch (err) {
      setDevToolsMessage(userFacingMessage(err, 'Something went wrong.'));
    } finally {
      setIsUnlocking(false);
    }
  }

  /**
   * Dev tools "Add 15 test applications" (docs/08 Step 8): 15 `applied` applications dated
   * today, then the same "log entry added" follow-up log-entry.tsx does — recompute
   * log_count missions, award XP for any that just completed, and either way run the
   * recommendation engine so R1 ("≥ 15 applications, < 10% response rate") fires right away.
   */
  async function handleAddTestApplications() {
    if (!session || !squadId) return;
    setDevToolsMessage(null);
    setIsAddingTestApps(true);
    try {
      await createTestApplications(squadId, 15);
      const completedMissions = await recomputeLogCountMissions(squadId);
      if (completedMissions.length > 0) {
        await processEvent(completedMissions.map((mission) => ({ kind: 'mission' as const, mission })), squadId);
      } else {
        await runRecommendationEngine();
      }
      setDevToolsMessage('Added 15 test applications.');
    } catch (err) {
      setDevToolsMessage(userFacingMessage(err, 'Something went wrong.'));
    } finally {
      setIsAddingTestApps(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <HeaderBar />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.titleRow}>
          <Text accessibilityRole="header" style={styles.title}>Me</Text>
          <AccessiblePressable
            accessibilityRole="button"
            accessibilityLabel="Settings"
            onPress={() => router.push('/settings')}
            style={styles.settingsButton}>
            <Ionicons name="settings-outline" size={fontSizes.xl} color={colors.text} />
          </AccessiblePressable>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {isLoading ? <ActivityIndicator color={colors.textMuted} /> : null}
        {!profile && !error && !isLoading ? <Text style={styles.role}>Your profile is still getting ready.</Text> : null}

        {profile ? (
          <Card>
            <View style={styles.profileHeader}>
              <View style={styles.avatar}>
                <Text style={styles.avatarLetter}>{(profile.displayName ?? '?').charAt(0).toUpperCase()}</Text>
              </View>
              <View style={styles.profileHeaderText}>
                <Text style={styles.name}>{profile.displayName ?? 'Unnamed'}</Text>
                <Text style={styles.role}>{profile.targetRole ?? 'No target role yet'}</Text>
              </View>
            </View>

            {profile.targetDate ? (
              <Text style={styles.targetLine}>
                Target: {formatTargetDate(profile.targetDate)} · {daysUntil(profile.targetDate)} days to target
              </Text>
            ) : null}
          </Card>
        ) : null}

        <Card>
          <Text style={styles.sectionTitle}>Badges</Text>
          {badgeError ? <Text style={styles.error} accessibilityRole="alert">{badgeError}</Text> : null}
          {!earnedBadgeKeys && !badgeError ? <ActivityIndicator color={colors.textMuted} /> : null}
          <View style={styles.badgeGrid}>
            {earnedBadgeKeys && BADGES.map((badge) => {
              const earned = earnedBadgeKeys.includes(badge.key);
              return (
                <View key={badge.key} style={styles.badgeCell}>
                  <Text style={[styles.badgeIcon, !earned && styles.badgeIconUnearned]}>{badge.icon}</Text>
                  <Text style={[styles.badgeName, !earned && styles.badgeNameUnearned]}>
                    {earned ? badge.name : '?'}
                  </Text>
                </View>
              );
            })}
          </View>
        </Card>

        {config.devTools ? (
          <Card>
            <Text style={styles.devToolsTitle}>Dev tools</Text>
            <Text style={styles.devToolsHint}>
              Approval and log-count missions can't be completed until later steps — unlock every stage to test
              past Stage 1 without playing through it.
            </Text>
            <Button label="Unlock all stages" variant="secondary" onPress={handleUnlockAllStages} loading={isUnlocking} />
            <Button
              label="Add 15 test applications"
              variant="secondary"
              onPress={handleAddTestApplications}
              loading={isAddingTestApps}
            />
            {devToolsMessage ? <Text style={styles.devToolsMessage}>{devToolsMessage}</Text> : null}
          </Card>
        ) : null}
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
    gap: spacing.lg,
    padding: spacing.xl,
  },
  title: {
    color: colors.text,
    fontSize: fontSizes.display,
    fontWeight: fontWeights.bold,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.md,
  },
  settingsButton: {
    padding: spacing.sm,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.pill,
  },
  error: {
    color: colors.danger,
    fontSize: fontSizes.sm,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    color: colors.text,
    fontSize: fontSizes.xl,
    fontWeight: fontWeights.bold,
  },
  profileHeaderText: {
    gap: spacing.xs,
  },
  name: {
    color: colors.text,
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.bold,
  },
  role: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
  targetLine: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
  devToolsTitle: {
    color: colors.text,
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.semibold,
  },
  devToolsHint: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
  devToolsMessage: {
    color: colors.text,
    fontSize: fontSizes.sm,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.semibold,
  },
  badgeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.lg,
  },
  badgeCell: {
    width: 72,
    alignItems: 'center',
    gap: spacing.xs,
  },
  badgeIcon: {
    fontSize: fontSizes.xxl,
  },
  badgeIconUnearned: {
    opacity: 0.3,
  },
  badgeName: {
    color: colors.text,
    fontSize: fontSizes.xs,
    fontWeight: fontWeights.medium,
    textAlign: 'center',
  },
  badgeNameUnearned: {
    color: colors.textMuted,
  },
}));
