// Settings for AI personalization, sample history, account progress, and sign-out.

import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { config } from '@/config';
import { useAuth } from '@/context/AuthContext';
import { useGame } from '@/context/GameContext';
import { useSquad } from '@/context/SquadContext';
import { colors, fontSizes, fontWeights, spacing } from '@/theme';
import { userFacingMessage } from '@/utils/userFacingError';

export default function SettingsScreen() {
  const { signOut } = useAuth();
  const { profile, isLoading, error: profileError, aiKeyRejected, setAiEnabled, hasSampleHistory, loadSampleHistory, resetMyProgress } = useGame();
  const { refresh: refreshSquad } = useSquad();
  const [sampleLoaded, setSampleLoaded] = useState<boolean | null>(null);
  const [sampleCheckError, setSampleCheckError] = useState(false);
  const [progressAction, setProgressAction] = useState<'load' | 'reset' | null>(null);
  const actionInFlight = useRef(false);
  const sampleCheck = useRef(0);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const check = ++sampleCheck.current;
    setSampleLoaded(null);
    setSampleCheckError(false);
    void hasSampleHistory().then(
      (loaded) => {
        if (check === sampleCheck.current) setSampleLoaded(loaded);
      },
      () => {
        // The load operation also checks the marker, so the user can still retry.
        if (check === sampleCheck.current) {
          setSampleLoaded(false);
          setSampleCheckError(true);
        }
      },
    );
    return () => { sampleCheck.current += 1; };
  }, [hasSampleHistory]);

  async function changeProgress(action: 'load' | 'reset') {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setProgressAction(action);
    setSampleCheckError(false);
    setError(null);
    setSuccess(null);
    try {
      if (action === 'load') {
        const loaded = await loadSampleHistory();
        sampleCheck.current += 1;
        setSampleLoaded(true);
        setSuccess(loaded ? 'Sample history loaded.' : 'Sample history was already loaded.');
      } else {
        await resetMyProgress();
        sampleCheck.current += 1;
        setSampleLoaded(false);
        setSuccess('Your progress was reset.');
      }
      void refreshSquad(); // The squad provider reports partial refresh failures on its tab.
    } catch (err) {
      setError(userFacingMessage(err, 'Could not update your progress.'));
    } finally {
      setProgressAction(null);
      actionInFlight.current = false;
    }
  }

  function confirmLoad() {
    Alert.alert('Load sample history', 'This adds about 4 weeks of sample activity to your account. Continue?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Load', onPress: () => void changeProgress('load') },
    ]);
  }

  function confirmReset() {
    Alert.alert('Reset my progress', 'Erase all your progress? Your account and squad stay.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: () => void changeProgress('reset') },
    ]);
  }

  async function changePreference(enabled: boolean) {
    setError(null);
    setIsSaving(true);
    try {
      await setAiEnabled(enabled);
    } catch (err) {
      setError(userFacingMessage(err, 'Could not save your AI preference.'));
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
      setError(userFacingMessage(err, 'Could not log out.'));
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {isLoading ? <ActivityIndicator color={colors.accent} /> : null}
      {profileError ? <Text style={styles.error} accessibilityRole="alert">{profileError}</Text> : null}
      <Card>
        <View style={styles.row}>
          <Text style={styles.label}>AI personalization</Text>
          <Switch
            accessibilityLabel="AI personalization"
            value={profile?.aiEnabled ?? false}
            onValueChange={changePreference}
            disabled={!profile || isSaving || isSigningOut || progressAction !== null}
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
      <Card>
        <View style={styles.progressActions}>
          {sampleLoaded === null && progressAction === null ? <ActivityIndicator color={colors.accent} /> : null}
          {sampleCheckError ? (
            <Text style={styles.error} accessibilityRole="alert">Could not check your sample history. Tap Load sample history to try again.</Text>
          ) : null}
          <Button
            label="Load sample history"
            onPress={confirmLoad}
            loading={progressAction === 'load'}
            disabled={!profile || isSaving || isSigningOut || progressAction !== null || sampleLoaded !== false}
          />
          {sampleLoaded && !success ? <Text style={styles.status}>Sample history is already loaded.</Text> : null}
          <Button
            label="Reset my progress"
            variant="secondary"
            onPress={confirmReset}
            loading={progressAction === 'reset'}
            disabled={!profile || isSaving || isSigningOut || progressAction !== null}
          />
          {success ? <Text style={styles.status} accessibilityRole="alert">{success}</Text> : null}
        </View>
      </Card>
      <Button
        label="Log out"
        variant="secondary"
        onPress={logOut}
        loading={isSigningOut}
        disabled={isSaving || progressAction !== null}
      />
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.xl, gap: spacing.lg },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  progressActions: { gap: spacing.md },
  label: { flex: 1, color: colors.text, fontSize: fontSizes.lg, fontWeight: fontWeights.semibold },
  status: { color: colors.textMuted, fontSize: fontSizes.sm },
  error: { color: colors.danger, fontSize: fontSizes.sm },
});
