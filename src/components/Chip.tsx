// Reusable selectable chip — a small rounded pill that toggles selected/unselected.

import { Text } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

type Props = {
  label: string;
  selected: boolean;
  onPress: () => void;
};

export function Chip({ label, selected, onPress }: Props) {
  const styles = useStyles();
  return (
    <AccessiblePressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.base, selected && styles.selected, pressed && styles.pressed]}>
      <Text style={[styles.label, selected && styles.selectedLabel]}>{label}</Text>
    </AccessiblePressable>
  );
}

const useStyles = createThemedStyles((colors) => ({
  base: {
    maxWidth: '100%',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.controlBorder,
    backgroundColor: colors.surface,
  },
  selected: {
    backgroundColor: colors.surfaceAlt,
    borderColor: colors.textMuted,
  },
  pressed: {
    transform: [{ scale: 0.98 }],
  },
  label: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
  },
  selectedLabel: {
    color: colors.text,
    fontWeight: fontWeights.semibold,
  },
}));

export default Chip;
