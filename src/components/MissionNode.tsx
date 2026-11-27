// One mission node on a stage island (docs/03 #6): an icon + color by status, pulsing
// while available. Tappable unless the mission is still locked.

import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text } from 'react-native';

import type { MissionStatus } from '@/repo/missionsRepo';
import { colors, fontSizes, fontWeights, radii, spacing } from '@/theme';

type Props = {
  title: string;
  status: MissionStatus;
  onPress: () => void;
};

const STATUS_ICON: Record<MissionStatus, string> = {
  locked: '🔒',
  available: '●',
  pending_approval: '⏳',
  completed: '✅',
};

const STATUS_COLOR: Record<MissionStatus, string> = {
  locked: colors.locked,
  available: colors.accent,
  pending_approval: colors.warning,
  completed: colors.success,
};

export function MissionNode({ title, status, onPress }: Props) {
  const pulse = useRef(new Animated.Value(1)).current;
  const isLocked = status === 'locked';

  useEffect(() => {
    if (status !== 'available') return undefined;

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.45, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [status, pulse]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isLocked }}
      disabled={isLocked}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && !isLocked && styles.pressed]}>
      <Animated.Text
        style={[styles.icon, { color: STATUS_COLOR[status], opacity: status === 'available' ? pulse : 1 }]}>
        {STATUS_ICON[status]}
      </Animated.Text>
      <Text style={[styles.title, isLocked && styles.titleLocked]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceAlt,
  },
  pressed: {
    opacity: 0.8,
  },
  icon: {
    fontSize: fontSizes.lg,
    width: 24,
    textAlign: 'center',
  },
  title: {
    flex: 1,
    color: colors.text,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.medium,
  },
  titleLocked: {
    color: colors.textFaint,
  },
});

export default MissionNode;
