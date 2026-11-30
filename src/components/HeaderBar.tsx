// Shown at the top of every tab (docs/03 #6): level + title, an XP progress bar, and the
// daily/weekly streaks with the display rule applied (docs/05 §4). Reads straight from
// GameContext — renders nothing until the profile has loaded.

import { StyleSheet, Text, View } from 'react-native';

import { SquadSwitcher } from '@/components/SquadSwitcher';
import { useGame } from '@/context/GameContext';
import { displayStreaks } from '@/game/streaks';
import { progressWithinLevel } from '@/game/xp';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

export function HeaderBar() {
  const styles = useStyles();
  const { profile } = useGame();

  if (!profile) return null;

  const levelProgress = progressWithinLevel(profile.xpTotal);
  if (profile.xpTotal === 0) {
    return (
      <View style={styles.container}>
        <Text style={styles.levelLabel}>{levelProgress.title}</Text>
        <SquadSwitcher />
      </View>
    );
  }

  const streaks = displayStreaks({
    dailyStreak: profile.dailyStreak,
    weeklyStreak: profile.weeklyStreak,
    lastActiveDate: profile.lastActiveDate,
  });
  const fraction = levelProgress.xpSpanToNext > 0 ? levelProgress.xpIntoLevel / levelProgress.xpSpanToNext : 1;

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <Text style={styles.levelLabel}>
          Lv {levelProgress.level} {levelProgress.title}
        </Text>
        <View style={styles.streaks}>
          <Text style={styles.streakText}>🔥 {streaks.dailyStreak}</Text>
          <Text style={styles.streakText}>📅 {streaks.weeklyStreak}</Text>
        </View>
      </View>

      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${Math.min(100, Math.max(0, fraction * 100))}%` }]} />
      </View>

      <SquadSwitcher />
      <Text style={styles.xpLabel}>
        {levelProgress.nextLevelTitle
          ? `${levelProgress.xpIntoLevel} / ${levelProgress.xpSpanToNext} XP to Lv ${levelProgress.level + 1}`
          : `${profile.xpTotal} XP · max level`}
      </Text>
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
  streaks: {
    flexDirection: 'row',
    gap: spacing.md,
  },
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
