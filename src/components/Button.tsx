// Reusable action button with readable blocked states and an explanation.

import { ActivityIndicator, Text, View, type GestureResponderEvent } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';

type Props = {
  label: string;
  accessibilityLabel?: string;
  onPress: (event: GestureResponderEvent) => void;
  variant?: 'primary' | 'secondary';
  /** A visible reason also makes the action unavailable. */
  disabledReason?: string | null;
  loading?: boolean;
};

export function Button({ label, accessibilityLabel, onPress, variant = 'primary', disabledReason, loading = false }: Props) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const reason = loading ? 'Please wait for this action to finish.' : disabledReason;
  const isDisabled = Boolean(reason);
  const isPrimary = variant === 'primary';

  return (
    <View style={styles.group}>
      <AccessiblePressable
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityHint={reason ?? undefined}
        accessibilityState={{ busy: loading }}
        onPress={onPress}
        disabled={isDisabled}
        style={({ pressed }) => [
          styles.base,
          isPrimary ? styles.primary : styles.secondary,
          isDisabled && styles.disabled,
          pressed && !isDisabled && styles.pressed,
          pressed && !isDisabled && isPrimary && styles.primaryPressed,
        ]}>
        {loading ? <ActivityIndicator accessible={false} color={colors.disabledText} /> : null}
        <Text style={[isPrimary ? styles.primaryLabel : styles.secondaryLabel, isDisabled && styles.disabledLabel]}>
          {label}
        </Text>
      </AccessiblePressable>
      {reason ? <Text accessibilityLiveRegion="polite" style={styles.helper}>{reason}</Text> : null}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  group: { gap: spacing.xs },
  base: {
    minHeight: spacing.xxxl,
    borderRadius: radii.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  primary: { backgroundColor: colors.accentButton },
  primaryPressed: { backgroundColor: colors.accentPressed },
  secondary: { borderWidth: 1, borderColor: colors.controlBorder },
  disabled: { backgroundColor: colors.disabledSurface, borderColor: colors.disabledBorder, borderWidth: 1 },
  pressed: { transform: [{ scale: 0.98 }] },
  primaryLabel: { color: colors.textOnAccent, fontSize: fontSizes.md, fontWeight: fontWeights.semibold, flexShrink: 1, textAlign: 'center' },
  secondaryLabel: { color: colors.text, fontSize: fontSizes.md, fontWeight: fontWeights.semibold, flexShrink: 1, textAlign: 'center' },
  disabledLabel: { color: colors.disabledText },
  helper: { color: colors.textMuted, fontSize: fontSizes.sm },
}));

export default Button;
