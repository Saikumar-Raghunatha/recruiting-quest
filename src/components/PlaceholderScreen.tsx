// Temporary themed placeholder used by every route until its real screen is built.

import { StyleSheet, Text, View } from 'react-native';

import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

type Props = {
  /** Screen name, e.g. "Journey". */
  name: string;
  /** The Expo Router address, e.g. "app/(tabs)/journey.tsx". */
  route: string;
  /** Which build step fills this screen in. */
  comingIn?: string;
};

export function PlaceholderScreen({ name, route, comingIn }: Props) {
  const styles = useStyles();
  return (
    <View style={styles.container}>
      <Text style={styles.name}>{name}</Text>
      <View style={styles.badge}>
        <Text style={styles.route}>{route}</Text>
      </View>
      {comingIn ? <Text style={styles.note}>Built in {comingIn}</Text> : null}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.xl,
    backgroundColor: colors.background,
  },
  name: {
    color: colors.text,
    fontSize: fontSizes.xxl,
    fontWeight: fontWeights.bold,
  },
  badge: {
    backgroundColor: colors.accentWash,
    borderColor: colors.accent,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  route: {
    color: colors.accentSoft,
    fontSize: fontSizes.sm,
  },
  note: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
}));

export default PlaceholderScreen;
