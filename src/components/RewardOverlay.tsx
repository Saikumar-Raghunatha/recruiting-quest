// Global celebration overlay (docs/03 O1): "+XP", then "LEVEL UP!" if it applies, then any
// badge cards — everything one processEvent call earned, shown together. Rendered once in
// app/_layout.tsx; auto-dismisses after ~2s or on tap. Built-in Animated (no extra
// animation library) plus a light haptic buzz (expo-haptics) when it appears.

import * as Haptics from 'expo-haptics';
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { useGame } from '@/context/GameContext';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

const VISIBLE_MS = 2000;

export function RewardOverlay() {
  const styles = useStyles();
  const { rewardPayload, dismissReward } = useGame();
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.85)).current;

  useEffect(() => {
    if (!rewardPayload) return undefined;

    opacity.setValue(0);
    scale.setValue(0.85);

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);

    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, useNativeDriver: true }),
    ]).start();

    const timer = setTimeout(dismissReward, VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [rewardPayload, opacity, scale, dismissReward]);

  if (!rewardPayload) return null;

  return (
    <AccessiblePressable style={styles.backdrop} onPress={dismissReward} accessibilityRole="button"
      accessibilityLabel={`Reward: ${rewardPayload.xpAwarded} XP${rewardPayload.leveledUp ? `, level ${rewardPayload.newLevel}` : ''}${rewardPayload.badges.length > 0 ? `, ${rewardPayload.badges.map(({ name }) => name).join(', ')}` : ''}`}
      accessibilityHint="Dismiss reward notification">
      <Animated.View style={[styles.card, { opacity, transform: [{ scale }] }]}>
        <Text style={styles.xpText}>+{rewardPayload.xpAwarded} XP</Text>

        {rewardPayload.leveledUp ? (
          <Text style={styles.levelUpText}>
            LEVEL UP! Lv {rewardPayload.newLevel} {rewardPayload.newLevelTitle}
          </Text>
        ) : null}

        {rewardPayload.badges.map((badge) => (
          <View key={badge.key} style={styles.badgeRow}>
            <Text style={styles.badgeIcon}>{badge.icon}</Text>
            <Text style={styles.badgeName}>{badge.name}</Text>
          </View>
        ))}
      </Animated.View>
    </AccessiblePressable>
  );
}

const useStyles = createThemedStyles((colors) => ({
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.scrim,
  },
  card: {
    minWidth: 220,
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accent,
    borderRadius: radii.lg,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.xxl,
    shadowColor: colors.accent,
    shadowOpacity: 0.4,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 0 },
  },
  xpText: {
    color: colors.accentSoft,
    fontSize: fontSizes.xxl,
    fontWeight: fontWeights.bold,
  },
  levelUpText: {
    color: colors.text,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.bold,
    textAlign: 'center',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  badgeIcon: {
    fontSize: fontSizes.xl,
  },
  badgeName: {
    color: colors.text,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.semibold,
  },
}));

export default RewardOverlay;
