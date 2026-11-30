// Welcome screen: logo, tagline, Create account / Log in (docs/03 #1).

import { useRouter } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

export default function WelcomeScreen() {
  const styles = useStyles();
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Text accessibilityRole="header" style={styles.wordmark}>Recruiting Quest</Text>
          <Text style={styles.tagline}>One small step at a time.</Text>
        </View>

        <View style={styles.actions}>
          <Button label="Create account" onPress={() => router.push('/(auth)/sign-up')} />
          <Button label="Log in" variant="secondary" onPress={() => router.push('/(auth)/log-in')} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = createThemedStyles((colors) => ({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'space-between',
    gap: spacing.xl,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  hero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  wordmark: {
    color: colors.text,
    textAlign: 'center',
    fontSize: fontSizes.display,
    fontWeight: fontWeights.bold,
  },
  tagline: {
    color: colors.textMuted,
    fontSize: fontSizes.md,
  },
  actions: {
    gap: spacing.md,
  },
}));
