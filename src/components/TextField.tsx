// Reusable labeled text input, with an optional inline error line underneath.

import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';

type Props = TextInputProps & {
  label: string;
  /** Shown under the field in red when set; also outlines the field in red. */
  error?: string | null;
};

export function TextField({ label, error, style, ...inputProps }: Props) {
  const styles = useStyles();
  const { colors, scheme } = useAppTheme();
  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        keyboardAppearance={scheme}
        placeholderTextColor={colors.textFaint}
        style={[styles.input, Boolean(error) && styles.inputError, style]}
        {...inputProps}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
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
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.text,
    fontSize: fontSizes.md,
  },
  inputError: {
    borderColor: colors.danger,
  },
  error: {
    color: colors.danger,
    fontSize: fontSizes.xs,
  },
}));

export default TextField;
