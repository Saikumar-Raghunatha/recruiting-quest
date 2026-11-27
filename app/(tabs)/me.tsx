// Me tab: basic profile info (docs/03 #10) plus a Dev tools section, shown only when
// EXPO_PUBLIC_DEV_TOOLS=true (AGENTS.md §7). Level, XP, badges and Settings come later
// (Step 6, Step 9) — this step only needs enough of the screen to host Dev tools.

import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { config } from '@/config';
import { useAuth } from '@/context/AuthContext';
import { devUnlockAllStages } from '@/repo/missionsRepo';
import { getMyProfile, type Profile } from '@/repo/profilesRepo';
import { colors, fontSizes, fontWeights, radii, spacing } from '@/theme';
import { daysUntil } from '@/utils/dates';

function formatTargetDate(dateString: string): string {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function MeScreen() {
  const { session } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [isUnlocking, setIsUnlocking] = useState(false);
  const [devToolsMessage, setDevToolsMessage] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      let isCurrent = true;

      getMyProfile(session.user.id)
        .then((result) => {
          if (isCurrent) {
            setProfile(result);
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

  async function handleUnlockAllStages() {
    if (!session) return;
    setDevToolsMessage(null);
    setIsUnlocking(true);
    try {
      await devUnlockAllStages(session.user.id);
      setDevToolsMessage('All stages unlocked.');
    } catch (err) {
      setDevToolsMessage(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setIsUnlocking(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Me</Text>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!profile && !error ? <ActivityIndicator color={colors.accent} /> : null}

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
});
