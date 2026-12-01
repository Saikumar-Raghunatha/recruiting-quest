// Global banner for Nudge & Cheer (docs/03 O3): "<name> cheered you 👏" or "<name> nudged
// you — time to log something 👋". Tap opens the Encouragements list. Disappears after 6s,
// same as the Approval banner it's modeled on.

import { useIsFocused, useRouter } from 'expo-router';
import { Text } from 'react-native';
import { AccessiblePressable } from '@/components/AccessiblePressable';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useEncouragements } from '@/context/EncouragementContext';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

export function EncouragementBanner({ overlay = false }: { overlay?: boolean }) {
  const styles = useStyles();
  const router = useRouter();
  const isFocused = useIsFocused();
  const { banner, dismissBanner } = useEncouragements();

  if (!banner || !isFocused) return null;

  function handlePress() {
    dismissBanner();
    router.push('/encouragements');
  }

  const text = banner.kind === 'cheer'
    ? `${banner.senderName} cheered you 👏`
    : `${banner.senderName} nudged you — time to log something 👋`;

  const notice = (
    <AccessiblePressable style={styles.banner} onPress={handlePress} accessibilityRole="button">
      <Text style={styles.text}>{text}</Text>
    </AccessiblePressable>
  );

  return overlay ? (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']} pointerEvents="box-none">
      {notice}
    </SafeAreaView>
  ) : notice;
}

const useStyles = createThemedStyles((colors) => ({
  safeArea: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  banner: {
    margin: spacing.md,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.md,
  },
  text: {
    color: colors.text,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
  },
}));
