// Shown at the top of every tab (docs/03 #6): level + title, an XP progress bar, and the
// a daily streak chip and details from saved activity (docs/05 §4). Reads from
// GameContext — renders nothing until the profile has loaded.

import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Modal, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { SquadSwitcher } from '@/components/SquadSwitcher';
import { useGame } from '@/context/GameContext';
import { displayStreaks, STREAK_FREEZE_RULE, STREAK_RULE } from '@/game/streaks';
import { progressWithinLevel } from '@/game/xp';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import { userFacingMessage } from '@/utils/userFacingError';

function formatDays(days: number, active = false) {
  return `${days} ${active ? 'active ' : ''}${days === 1 ? 'day' : 'days'}`;
}

export function HeaderBar({ onJourney = false, hasApplicationHero = false }: { onJourney?: boolean; hasApplicationHero?: boolean }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const router = useRouter();
  const { profile, bestWeekDays, canUseStreakFreeze, applyStreakFreeze } = useGame();
  const [showStreakInfo, setShowStreakInfo] = useState(false);
  const [freezeBusy, setFreezeBusy] = useState(false);
  const [freezeError, setFreezeError] = useState<string | null>(null);

  if (!profile) return null;

  const levelProgress = progressWithinLevel(profile.xpTotal);
  const streaks = displayStreaks(profile);
  const hasXp = profile.xpTotal > 0;
  const hasStreak = streaks.dailyStreak > 0;
  const fraction = levelProgress.xpSpanToNext > 0 ? levelProgress.xpIntoLevel / levelProgress.xpSpanToNext : 1;

  function openStreakInfo() {
    setFreezeError(null);
    setShowStreakInfo(true);
  }

  async function useFreeze() {
    setFreezeBusy(true);
    setFreezeError(null);
    try {
      await applyStreakFreeze();
    } catch (err) {
      setFreezeError(userFacingMessage(err, 'Could not use your streak freeze. Try again.'));
    } finally {
      setFreezeBusy(false);
    }
  }

  return (
    <View style={[styles.container, onJourney && styles.journeyContainer]}>
      <View style={styles.streakLine}>
        <Chip label={hasStreak ? `🔥 ${streaks.dailyStreak}-day streak` : '🔥 Start your streak today'}
          selected={false} onPress={openStreakInfo} />
        <AccessiblePressable accessibilityLabel="Streak details" accessibilityState={{ expanded: showStreakInfo }}
          onPress={openStreakInfo} style={styles.infoButton}>
          <Ionicons name="information-circle-outline" size={fontSizes.lg} color={colors.textMuted} />
        </AccessiblePressable>
      </View>
      <Modal visible={showStreakInfo} transparent animationType="slide" onRequestClose={() => setShowStreakInfo(false)}>
        <View style={styles.backdrop}>
          <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.sheet} accessibilityViewIsModal>
            <ScrollView contentContainerStyle={styles.sheetContent}>
              <Text accessibilityRole="header" style={styles.sheetTitle}>Your streak</Text>
              <Text style={styles.sheetText}>Current streak · {formatDays(streaks.dailyStreak)}</Text>
              <Text style={styles.sheetText}>Best streak · {formatDays(profile.bestDailyStreak)}</Text>
              <Text style={styles.sheetText}>Best week · {bestWeekDays == null ? 'Unavailable' : formatDays(bestWeekDays, true)}</Text>
              <Text style={styles.sheetNote}>{STREAK_RULE}</Text>
              {canUseStreakFreeze ? (
                <>
                  <Text style={styles.sheetNote}>{STREAK_FREEZE_RULE}</Text>
                  <Button label="Use one-day freeze" variant="secondary" loading={freezeBusy} onPress={() => void useFreeze()} />
                </>
              ) : null}
              {freezeError ? <Text style={styles.error} accessibilityRole="alert">{freezeError}</Text> : null}
              <Button label="Close" variant="secondary" onPress={() => setShowStreakInfo(false)} />
            </ScrollView>
          </SafeAreaView>
        </View>
      </Modal>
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
  streakLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: spacing.xs },
  infoButton: { alignItems: 'center' },
  action: { alignSelf: 'flex-start' },
  actionLabel: { color: colors.text, fontSize: fontSizes.sm, fontWeight: fontWeights.semibold },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  sheet: { maxHeight: '90%', backgroundColor: colors.surface, borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl },
  sheetContent: { padding: spacing.xl, gap: spacing.md },
  sheetTitle: { color: colors.text, fontSize: fontSizes.xl, fontWeight: fontWeights.bold },
  sheetText: { color: colors.text, fontSize: fontSizes.md },
  sheetNote: { color: colors.textMuted, fontSize: fontSizes.sm },
  error: { color: colors.danger, fontSize: fontSizes.sm },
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
