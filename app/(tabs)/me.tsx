// Me tab: the header bar, basic profile info (docs/03 #10), a badges grid (earned in
// color, unearned grey with the name hidden), and a Dev tools section shown only when
// EXPO_PUBLIC_DEV_TOOLS=true (AGENTS.md §7). Settings comes later (Step 9).

import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { HeaderBar } from '@/components/HeaderBar';
import { config } from '@/config';
import { useAuth } from '@/context/AuthContext';
import { useGame } from '@/context/GameContext';
import { BADGES } from '@/game/catalog';
import { listMyBadgeKeys } from '@/repo/badgesRepo';
import { colors, fontSizes, fontWeights, radii, spacing } from '@/theme';
import { daysUntil, parseLocalDateString } from '@/utils/dates';

function formatTargetDate(dateString: string): string {
  return parseLocalDateString(dateString).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function MeScreen() {
  const { session } = useAuth();
  const { profile, isLoading, error, refreshProfile, unlockAllStages } = useGame();

  const [earnedBadgeKeys, setEarnedBadgeKeys] = useState<string[]>([]);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [devToolsMessage, setDevToolsMessage] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      refreshProfile();
      if (session) listMyBadgeKeys(session.user.id).then(setEarnedBadgeKeys).catch(() => undefined);
    }, [refreshProfile, session]),
  );

  async function handleUnlockAllStages() {
    setDevToolsMessage(null);
    setIsUnlocking(true);
    try {
      await unlockAllStages();
      setDevToolsMessage('All stages unlocked.');
    } catch (err) {
      setDevToolsMessage(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setIsUnlocking(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <HeaderBar />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Me</Text>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {isLoading ? <ActivityIndicator color={colors.accent} /> : null}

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
          <View style={styles.badgeGrid}>
            {BADGES.map((badge) => {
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
            {devToolsMessage ? <Text style={styles.devToolsMessage}>{devToolsMessage}</Text> : null}
          </Card>
        ) : null}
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
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: radii.pill,
    backgroundColor: colors.accentWash,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    color: colors.accentSoft,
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
    color: colors.accentSoft,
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
    color: colors.textFaint,
  },
});
