// Reusable labeled text input, with an optional inline error line underneath.

import { useState, type ComponentRef, type Ref } from 'react';
import { Text, TextInput, View, type TextInputProps } from 'react-native';

import { fontSizes, fontWeights, minTapTarget, radii, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';

type Props = TextInputProps & {
  label: string;
  ref?: Ref<ComponentRef<typeof TextInput>>;
  /** Shown under the field in red when set; also outlines the field in red. */
  error?: string | null;
  disabledReason?: string | null;
};

export function TextField({
  ref, label, error, disabledReason, style, onFocus, onBlur, accessibilityLabel, accessibilityHint, ...inputProps
}: Props) {
  const styles = useStyles();
  const { colors, scheme } = useAppTheme();
  const [focused, setFocused] = useState(false);
  const disabled = Boolean(disabledReason) || inputProps.editable === false;
  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        ref={ref}
        keyboardAppearance={scheme}
        placeholderTextColor={disabled ? colors.disabledText : colors.textMuted}
        {...inputProps}
        editable={!disabled}
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityHint={error ?? disabledReason ?? accessibilityHint}
        accessibilityState={{ ...inputProps.accessibilityState, disabled }}
        onFocus={(event) => { setFocused(true); onFocus?.(event); }}
        onBlur={(event) => { setFocused(false); onBlur?.(event); }}
        style={[styles.input, Boolean(error) && styles.inputError, disabled && styles.disabled, style, focused && styles.focus]}
      />
      {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
      {disabledReason ? <Text style={styles.helper}>{disabledReason}</Text> : null}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  container: {
    gap: spacing.xs,
  },
  label: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
  },
  input: {
    minHeight: minTapTarget,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.controlBorder,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.text,
    fontSize: fontSizes.md,
  },
  disabled: { backgroundColor: colors.disabledSurface, color: colors.disabledText, borderColor: colors.disabledBorder },
  focus: { outlineColor: colors.focus, outlineWidth: 2, outlineOffset: 2, outlineStyle: 'solid' },
  helper: { color: colors.textMuted, fontSize: fontSizes.sm },
  inputError: {
    borderColor: colors.danger,
  },
  error: {
    color: colors.danger,
    fontSize: fontSizes.xs,
  },
}));

export default TextField;
