// Squad setup (docs/03 #5): create a squad (shows the invite code to share) or join one
// by code. Either path goes to the Journey tab.

import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Share, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { SquadSizeField } from '@/components/SquadSizeField';
import { TextField } from '@/components/TextField';
import { useAuth } from '@/context/AuthContext';
import { useGame } from '@/context/GameContext';
import { useSquad } from '@/context/SquadContext';
import { createSquad, joinSquad, type Squad } from '@/repo/squadsRepo';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';
import { squadInviteMessage } from '@/utils/squadInvite';
import { parseSquadSettings } from '@/utils/squadSettings';
import { userFacingMessage } from '@/utils/userFacingError';

const INVITE_CODE_LENGTH = 6;

export default function SquadSetupScreen() {
  const styles = useStyles();
  const router = useRouter();
  const { session } = useAuth();
  const { refreshProfile } = useGame();
  const { refreshMemberships } = useSquad();
  const { code } = useLocalSearchParams<{ code?: string }>();

  const [createdSquad, setCreatedSquad] = useState<Squad | null>(null);
  const [copyLabel, setCopyLabel] = useState('Copy code');
  const [copyError, setCopyError] = useState(false);

  const [squadName, setSquadName] = useState('');
  const [weeklyGoalInput, setWeeklyGoalInput] = useState('');
  const [maxSizeInput, setMaxSizeInput] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const [joinCode, setJoinCode] = useState(code ?? '');
  useEffect(() => {
    if (code) setJoinCode(code);
  }, [code]);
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
      const { weeklyGoal, maxSize } = parseSquadSettings(weeklyGoalInput, maxSizeInput);
      const squad = await createSquad(trimmedName, weeklyGoal, maxSize);
      setCreatedSquad(squad);
      await Promise.all([refreshProfile(), refreshMemberships()]);
    } catch (err) {
      setCreateError(userFacingMessage(err, 'Something went wrong. Please try again.'));
    } finally {
      setIsCreating(false);
    }
  }

  async function handleCopyCode() {
    if (!createdSquad) return;
    setCopyError(false);
    try {
      if (await Clipboard.setStringAsync(createdSquad.inviteCode)) {
        setCopyLabel('Copied!');
        return;
      }
    } catch {
      // The code is still visible and can be shared verbally.
    }
    setCopyLabel('Copy code');
    setCopyError(true);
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
      await joinSquad(trimmedCode);
      await Promise.all([refreshProfile(), refreshMemberships()]);
      router.replace('/(tabs)/journey');
    } catch (err) {
      setJoinError(userFacingMessage(err, 'Something went wrong. Please try again.'));
    } finally {
      setIsJoining(false);
    }
  }

  const joinCard = (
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
      <Button label="Join" variant="secondary" onPress={handleJoinSquad} loading={isJoining} disabledReason={isCreating ? 'Wait while your squad is created.' : null} />
    </Card>
  );

  if (createdSquad) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.codeScreen}>
          <Text style={styles.title}>Your squad's invite code</Text>
          <Text style={styles.code}>{createdSquad.inviteCode}</Text>
          <Text style={styles.codeHint}>
            Share this code with teammates so they can join.
          </Text>
          <View style={styles.codeActions}>
            <Button label={copyLabel} variant="secondary" onPress={handleCopyCode} />
            <Button label="Share invite link" variant="secondary" onPress={() => {
              void Share.share({ message: squadInviteMessage(createdSquad.inviteCode) }).catch(() => setCopyError(true));
            }} />
            {copyError ? <Text accessibilityRole="alert" style={styles.error}>Could not copy the code. You can share it from this screen.</Text> : null}
            <Button label="Continue" onPress={handleContinue} />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.content}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={styles.title}>Find your squad</Text>

        {code ? joinCard : null}

        <Card>
          <Text accessibilityRole="header" style={styles.cardTitle}>Create a squad</Text>
          <TextField
            label="Squad name"
            value={squadName}
            onChangeText={setSquadName}
            placeholder="e.g. Longhorn Analysts"
          />
          <TextField
            accessibilityLabel="Weekly goal (applications)"
            label="Weekly goal (applications)"
            placeholder="e.g. 10 applications"
            value={weeklyGoalInput}
            onChangeText={setWeeklyGoalInput}
            keyboardType="number-pad"
          />
          <SquadSizeField value={maxSizeInput} onChange={setMaxSizeInput} disabledReason={isCreating ? 'Wait while your squad is created.' : null} />
          {createError ? <Text accessibilityRole="alert" style={styles.error}>{createError}</Text> : null}
          <Button label="Create" onPress={handleCreateSquad} loading={isCreating} disabledReason={isJoining ? 'Wait for the invite check to finish.' : null} />
        </Card>

        {!code ? joinCard : null}
        <Button label="Back to Journey" variant="secondary" onPress={handleContinue} />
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
    gap: spacing.xl,
    padding: spacing.xl,
  },
  title: {
    color: colors.text,
    fontSize: fontSizes.display,
    fontWeight: fontWeights.bold,
  },
  cardTitle: {
    color: colors.text,
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.semibold,
  },
  codeScreen: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.xl,
  },
  code: {
    color: colors.text,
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
  error: { color: colors.danger, fontSize: fontSizes.sm },
}));
