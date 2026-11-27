// Squad setup (docs/03 #5): create a squad (shows the invite code to share) or join one
// by code. Either path goes to the Journey tab.

import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { TextField } from '@/components/TextField';
import { useAuth } from '@/context/AuthContext';
import { createSquad, joinSquad, type Squad } from '@/repo/squadsRepo';
import { colors, fontSizes, fontWeights, spacing } from '@/theme';

const INVITE_CODE_LENGTH = 6;

export default function SquadSetupScreen() {
  const router = useRouter();
  const { session } = useAuth();

  const [createdSquad, setCreatedSquad] = useState<Squad | null>(null);
  const [copyLabel, setCopyLabel] = useState('Copy code');

  const [squadName, setSquadName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);

  async function handleCreateSquad() {
    setCreateError(null);

    const trimmedName = squadName.trim();
    if (!trimmedName) {
      setCreateError('Enter a squad name.');
      return;
    }
    if (!session) {
      setCreateError('Something went wrong. Please try again.');
      return;
    }

    setIsCreating(true);
    try {
      const squad = await createSquad(trimmedName, session.user.id);
      setCreatedSquad(squad);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setIsCreating(false);
    }
  }

  async function handleCopyCode() {
    if (!createdSquad) return;
    await Clipboard.setStringAsync(createdSquad.inviteCode);
    setCopyLabel('Copied!');
    setTimeout(() => setCopyLabel('Copy code'), 2000);
  }

  function handleContinue() {
    router.replace('/(tabs)/journey');
  }

  async function handleJoinSquad() {
    setJoinError(null);

    const trimmedCode = joinCode.trim().toUpperCase();
    if (trimmedCode.length !== INVITE_CODE_LENGTH) {
      setJoinError(`Enter the ${INVITE_CODE_LENGTH}-character code.`);
      return;
    }
    if (!session) {
      setJoinError('Something went wrong. Please try again.');
      return;
    }

    setIsJoining(true);
    try {
      await joinSquad(trimmedCode, session.user.id);
      router.replace('/(tabs)/journey');
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setIsJoining(false);
    }
  }

  if (createdSquad) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.codeScreen}>
          <Text style={styles.title}>Your squad's invite code</Text>
          <Text style={styles.code}>{createdSquad.inviteCode}</Text>
          <Text style={styles.codeHint}>
            Share this with up to {createdSquad.maxSize - 1} teammates so they can join.
          </Text>
          <View style={styles.codeActions}>
            <Button label={copyLabel} variant="secondary" onPress={handleCopyCode} />
            <Button label="Continue" onPress={handleContinue} />
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Join forces</Text>

        <Card>
          <Text style={styles.cardTitle}>Create a squad</Text>
          <TextField
            label="Squad name"
            value={squadName}
            onChangeText={setSquadName}
            placeholder="e.g. Longhorn Analysts"
            error={createError}
          />
          <Button label="Create" onPress={handleCreateSquad} loading={isCreating} />
        </Card>

        <Card>
          <Text style={styles.cardTitle}>Join a squad</Text>
          <TextField
            label="Invite code"
            value={joinCode}
            onChangeText={setJoinCode}
            placeholder="K7QX2M"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={INVITE_CODE_LENGTH}
            error={joinError}
          />
          <Button label="Join" variant="secondary" onPress={handleJoinSquad} loading={isJoining} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    gap: spacing.lg,
    padding: spacing.xl,
  },
  title: {
    color: colors.text,
    fontSize: fontSizes.xxl,
    fontWeight: fontWeights.bold,
  },
  cardTitle: {
    color: colors.text,
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.semibold,
  },
  codeScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  code: {
    color: colors.accent,
    fontSize: fontSizes.display,
    fontWeight: fontWeights.bold,
    letterSpacing: 4,
  },
  codeHint: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
    textAlign: 'center',
  },
  codeActions: {
    width: '100%',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
});
