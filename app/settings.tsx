// Settings for the AI personalization preference, provider status, and sign-out.

import { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { config } from '@/config';
import { useAuth } from '@/context/AuthContext';
import { useGame } from '@/context/GameContext';
import { colors, fontSizes, fontWeights, spacing } from '@/theme';

export default function SettingsScreen() {
  const { signOut } = useAuth();
  const { profile, aiKeyRejected, setAiEnabled } = useGame();
  const [isSaving, setIsSaving] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function changePreference(enabled: boolean) {
    setError(null);
    setIsSaving(true);
    try {
      await setAiEnabled(enabled);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your AI preference.');
    } finally {
      setIsSaving(false);
    }
  }

  async function logOut() {
    setError(null);
    setIsSigningOut(true);
    try {
      await signOut();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not log out.');
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Card>
        <View style={styles.row}>
          <Text style={styles.label}>AI personalization</Text>
          <Switch
            accessibilityLabel="AI personalization"
            value={profile?.aiEnabled ?? false}
            onValueChange={changePreference}
            disabled={!profile || isSaving || isSigningOut}
            trackColor={{ false: colors.surfaceAlt, true: colors.accent }}
          />
        </View>
        <Text style={styles.status}>
          {config.ai.isConfigured
            ? `Provider: ${config.ai.provider} · ✓ key found`
            : 'No key – using built-in missions'}
        </Text>
        {aiKeyRejected ? (
          <Text style={styles.error}>The provider rejected the request. Check the AI API key.</Text>
        ) : null}
      </Card>
      <Button label="Log out" variant="secondary" onPress={logOut} loading={isSigningOut} disabled={isSaving} />
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.xl, gap: spacing.lg },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  label: { flex: 1, color: colors.text, fontSize: fontSizes.lg, fontWeight: fontWeights.semibold },
  status: { color: colors.textMuted, fontSize: fontSizes.sm },
  error: { color: colors.danger, fontSize: fontSizes.sm },
});
