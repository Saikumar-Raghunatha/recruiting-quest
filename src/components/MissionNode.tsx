// Shows the mission title and a status icon in the Journey map.

import { Ionicons } from '@expo/vector-icons';
import { Text } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import type { MissionStatus } from '@/repo/missionsRepo';
import { fontSizes, fontWeights, radii, spacing, type ThemeColors } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';

type Props = {
  title: string;
  status: MissionStatus;
  onPress: () => void;
};

const STATUS_ICON: Record<MissionStatus, keyof typeof Ionicons.glyphMap> = {
  locked: 'lock-closed-outline',
  available: 'ellipse-outline',
  pending_approval: 'time-outline',
  completed: 'checkmark-circle-outline',
};

const STATUS_LABEL: Record<MissionStatus, string> = {
  locked: 'Locked',
  available: 'Available',
  pending_approval: 'Waiting for review',
  completed: 'Completed',
};

const STATUS_COLOR: Record<MissionStatus, keyof ThemeColors> = {
  locked: 'textMuted',
  available: 'textMuted',
  pending_approval: 'info',
  completed: 'success',
};

export function MissionNode({ title, status, onPress }: Props) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const isLocked = status === 'locked';

  return (
    <AccessiblePressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${STATUS_LABEL[status]}`}
      accessibilityHint={isLocked ? 'Complete the previous stage to unlock this mission.' : undefined}
      accessibilityState={{ disabled: isLocked }}
      disabled={isLocked}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && !isLocked && styles.pressed]}>
      <Ionicons
        name={STATUS_ICON[status]}
        size={fontSizes.lg}
        color={colors[STATUS_COLOR[status]]}
        style={styles.icon}
      />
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
    width: spacing.xl,
    textAlign: 'center',
  },
  title: {
    flex: 1,
    color: colors.text,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.medium,
  },
  titleLocked: {
    color: colors.textMuted,
  },
}));

export default MissionNode;
