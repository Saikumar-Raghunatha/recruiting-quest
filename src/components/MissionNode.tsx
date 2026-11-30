// One mission node on a stage island (docs/03 #6): an icon + color by status, pulsing
// while available. Tappable unless the mission is still locked.

import { useEffect, useRef } from 'react';
import { Animated, Text } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import type { MissionStatus } from '@/repo/missionsRepo';
import { fontSizes, fontWeights, radii, spacing, type ThemeColors } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';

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

const STATUS_LABEL: Record<MissionStatus, string> = {
  locked: 'Locked',
  available: 'Available',
  pending_approval: 'Waiting for review',
  completed: 'Completed',
};

const STATUS_COLOR: Record<MissionStatus, keyof ThemeColors> = {
  locked: 'locked',
  available: 'accent',
  pending_approval: 'warning',
  completed: 'success',
};

export function MissionNode({ title, status, onPress }: Props) {
  const styles = useStyles();
  const { colors } = useAppTheme();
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
    <AccessiblePressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${STATUS_LABEL[status]}`}
      accessibilityHint={isLocked ? 'Complete the previous stage to unlock this mission.' : undefined}
      accessibilityState={{ disabled: isLocked }}
      disabled={isLocked}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && !isLocked && styles.pressed]}>
      <Animated.Text
        style={[styles.icon, { color: colors[STATUS_COLOR[status]], opacity: status === 'available' ? pulse : 1 }]}>
        {STATUS_ICON[status]}
      </Animated.Text>
      <Text style={[styles.title, isLocked && styles.titleLocked]}>{title}</Text>
    </AccessiblePressable>
  );
}

const useStyles = createThemedStyles((colors) => ({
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
    transform: [{ scale: 0.98 }],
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
}));

export default MissionNode;
