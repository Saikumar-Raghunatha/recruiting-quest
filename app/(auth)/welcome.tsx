// Welcome screen: logo, tagline, Create account / Log in (docs/03 #1).

import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { colors, fontSizes, fontWeights, spacing } from '@/theme';

export default function WelcomeScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.hero}>
        <Text style={styles.wordmark}>🎯 Recruiting Quest</Text>
        <Text style={styles.tagline}>Recruiting, but it's a quest.</Text>
      </View>

      <View style={styles.actions}>
        <Button label="Create account" onPress={() => router.push('/(auth)/sign-up')} />
        <Button label="Log in" variant="secondary" onPress={() => router.push('/(auth)/log-in')} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'space-between',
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
});
