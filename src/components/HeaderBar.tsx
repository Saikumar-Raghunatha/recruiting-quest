// Shown at the top of every tab (docs/03 #6): level + title, an XP progress bar, and the
// daily/weekly streaks with the display rule applied (docs/05 §4). Reads straight from
// GameContext — renders nothing until the profile has loaded.

import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { SquadSwitcher } from '@/components/SquadSwitcher';
import { useGame } from '@/context/GameContext';
import { displayStreaks, STREAK_FREEZE_RULE, STREAK_RULE } from '@/game/streaks';
import { progressWithinLevel } from '@/game/xp';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import { userFacingMessage } from '@/utils/userFacingError';

export function HeaderBar() {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const router = useRouter();
  const { profile, canUseStreakFreeze, applyStreakFreeze } = useGame();

  if (!profile) return null;

  const levelProgress = progressWithinLevel(profile.xpTotal);
  const streaks = displayStreaks(profile);
  const hasXp = profile.xpTotal > 0;
  const hasStreak = streaks.dailyStreak > 0;
  const fraction = levelProgress.xpSpanToNext > 0 ? levelProgress.xpIntoLevel / levelProgress.xpSpanToNext : 1;

  function showStreakInfo() {
    Alert.alert('Daily streak', `${STREAK_RULE}

${STREAK_FREEZE_RULE}`, [
      { text: 'Close', style: 'cancel' },
      ...(canUseStreakFreeze ? [{
        text: 'Use one-day freeze',
        onPress: () => {
          void applyStreakFreeze().catch((err) => {
            Alert.alert('Streak freeze', userFacingMessage(err, 'Could not use your streak freeze. Try again.'));
          });
        },
      }] : []),
    ]);
  }

  const flame = (
    <AccessiblePressable
      accessibilityRole="button"
      accessibilityLabel={hasStreak ? `${streaks.dailyStreak}-day streak. Show streak rules` : 'Start your streak today. Show streak rules'}
      onPress={showStreakInfo}
      style={styles.flame}>
      <Text style={styles.streakText}>🔥 {hasStreak ? streaks.dailyStreak : 'Start your streak today'}</Text>
      <Ionicons name="information-circle-outline" size={fontSizes.md} color={colors.textMuted} />
    </AccessiblePressable>
  );

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <Text style={styles.levelLabel}>
          {hasXp ? `Lv ${levelProgress.level} ${levelProgress.title}` : levelProgress.title}
        </Text>
        <View style={styles.streaks}>
          {hasStreak ? flame : null}
          {streaks.weeklyStreak > 0 ? <Text accessibilityLabel={`${streaks.weeklyStreak}-week streak`} style={styles.streakText}>📅 {streaks.weeklyStreak}</Text> : null}
        </View>
      </View>
      {hasXp ? (
        <View style={styles.barTrack}>
          <View style={[styles.barFill, { width: `${Math.min(100, Math.max(0, fraction * 100))}%` }]} />
        </View>
      ) : null}
      {!hasStreak ? (
        <View style={styles.startStreak}>
          {flame}
          <AccessiblePressable accessibilityRole="button"
            onPress={() => router.push({ pathname: '/log-entry', params: { kind: 'application' } })}>
            <Text style={styles.actionLabel}>Log an application</Text>
          </AccessiblePressable>
        </View>
      ) : null}
      <SquadSwitcher />
      {hasXp ? (
        <Text style={styles.xpLabel}>
          {levelProgress.nextLevelTitle
            ? `${levelProgress.xpIntoLevel} / ${levelProgress.xpSpanToNext} XP to Lv ${levelProgress.level + 1}`
            : `${profile.xpTotal} XP · max level`}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  container: {
    gap: spacing.xs,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.background,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  levelLabel: {
    flexShrink: 1,
    color: colors.text,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.bold,
  },
  streaks: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flame: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  startStreak: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  actionLabel: { color: colors.accentSoft, fontSize: fontSizes.sm, fontWeight: fontWeights.semibold },
  streakText: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
  },
  barTrack: {
    height: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
  },
  xpLabel: {
    color: colors.textFaint,
    fontSize: fontSizes.xs,
  },
}));

export default HeaderBar;
