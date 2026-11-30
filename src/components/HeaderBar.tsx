// Shown at the top of every tab (docs/03 #6): level + title, an XP progress bar, and the
// daily/weekly streaks with the display rule applied (docs/05 §4). Reads straight from
// GameContext — renders nothing until the profile has loaded.

import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Alert, Text, View } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { SquadSwitcher } from '@/components/SquadSwitcher';
import { useGame } from '@/context/GameContext';
import { displayStreaks, STREAK_FREEZE_RULE, STREAK_RULE } from '@/game/streaks';
import { progressWithinLevel } from '@/game/xp';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import { userFacingMessage } from '@/utils/userFacingError';

export function HeaderBar({ onJourney = false, hasApplicationHero = false }: { onJourney?: boolean; hasApplicationHero?: boolean }) {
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
      <Ionicons name="flame-outline" size={fontSizes.lg} color={colors.warning} />
      <Text style={styles.streakText}>{hasStreak ? `${streaks.dailyStreak}-day streak` : 'Start your streak today'}</Text>
      <Ionicons name="information-circle-outline" size={fontSizes.md} color={colors.textMuted} />
    </AccessiblePressable>
  );

  const streakLine = (
    <View style={styles.streakLine}>
      {flame}
      {streaks.weeklyStreak > 0 ? (
        <Text style={styles.streakText}>{streaks.weeklyStreak}-week streak</Text>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.container, onJourney && styles.journeyContainer]}>
      {streakLine}
      <View style={styles.topRow}>
        <Text style={styles.levelLabel}>
          {hasXp ? `Lv ${levelProgress.level} ${levelProgress.title}` : levelProgress.title}
        </Text>
        <SquadSwitcher />
      </View>
      {hasXp ? (
        <>
          <View style={styles.barTrack}>
            <View style={[styles.barFill, { width: `${Math.min(100, Math.max(0, fraction * 100))}%` }]} />
          </View>
          <Text style={styles.xpLabel}>
            {levelProgress.nextLevelTitle
              ? `${levelProgress.xpIntoLevel} / ${levelProgress.xpSpanToNext} XP to Lv ${levelProgress.level + 1}`
              : `${profile.xpTotal} XP · max level`}
          </Text>
        </>
      ) : null}
      {!hasStreak && !hasApplicationHero ? (
        <AccessiblePressable
          style={styles.action}
          onPress={() => router.push({ pathname: '/log-entry', params: { kind: 'application' } })}>
          <Text style={styles.actionLabel}>Log an application</Text>
        </AccessiblePressable>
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
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.background,
  },
  journeyContainer: { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0, borderBottomWidth: 0 },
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
  streakLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: spacing.md },
  flame: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, maxWidth: '100%' },
  action: { alignSelf: 'flex-start' },
  actionLabel: { color: colors.text, fontSize: fontSizes.sm, fontWeight: fontWeights.semibold },
  streakText: {
    flexShrink: 1,
    color: colors.textMuted,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
  },
  barTrack: {
    height: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: radii.pill,
    backgroundColor: colors.progress,
  },
  xpLabel: {
    color: colors.textMuted,
    fontSize: fontSizes.xs,
  },
}));

export default HeaderBar;
