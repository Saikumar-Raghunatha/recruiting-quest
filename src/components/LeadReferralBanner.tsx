// Global banner for Shared job leads (docs/03 O4): "<name> referred you to <company> 🎯".
// Tap opens the Squad tab's Leads section. Disappears after 6s, same as the other banners
// it's modeled on (ApprovalBanner, EncouragementBanner).

import { useIsFocused, useRouter } from 'expo-router';
import { Text } from 'react-native';
import { AccessiblePressable } from '@/components/AccessiblePressable';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useLeads } from '@/context/LeadsContext';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

export function LeadReferralBanner({ overlay = false }: { overlay?: boolean }) {
  const styles = useStyles();
  const router = useRouter();
  const isFocused = useIsFocused();
  const { banner, dismissBanner } = useLeads();

  if (!banner || !isFocused) return null;

  function handlePress() {
    dismissBanner();
    router.push('/(tabs)/squad');
  }

  const notice = (
    <AccessiblePressable style={styles.banner} onPress={handlePress} accessibilityRole="button">
      <Text style={styles.text}>{banner.senderName} referred you to {banner.company} 🎯</Text>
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
