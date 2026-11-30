// Reusable card: a rounded, bordered surface for grouping content (e.g. Squad setup's
// "Create a squad" / "Join a squad" cards, docs/03 #5).

import { StyleSheet, View, type ViewProps } from 'react-native';

import { radii, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

export function Card({ style, ...viewProps }: ViewProps) {
  const styles = useStyles();
  return <View style={[styles.card, style]} {...viewProps} />;
}

const useStyles = createThemedStyles((colors) => ({
  card: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
}));

export default Card;
