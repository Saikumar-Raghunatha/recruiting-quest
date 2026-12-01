// Groups profile, squad, appearance, and account preferences on the Settings screen.

import Constants from 'expo-constants';
import { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';

import { AccessibleSwitch } from '@/components/AccessibleSwitch';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Chip } from '@/components/Chip';
import { FollowUpStatus } from '@/components/FollowUpStatus';
import { FollowUpTimeOptions } from '@/components/FollowUpTimeOptions';
import { SettingsPassword } from '@/components/SettingsPassword';
import { StackScrollView } from '@/components/StackScrollView';
import { TextField } from '@/components/TextField';
import { config } from '@/config';
import { useAuth } from '@/context/AuthContext';
import { useFollowUps } from '@/context/FollowUpContext';
import { useGame } from '@/context/GameContext';
import { useSquad } from '@/context/SquadContext';
import { followUpTime, followUpTimeLabel } from '@/game/followUp';
import { PROFILE_TARGET_ROLES, type ProfileDetails } from '@/repo/profilesRepo';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import type { ThemePreference } from '@/theme/preference';
import { parseLocalDateString } from '@/utils/dates';
import { parseSquadSettings } from '@/utils/squadSettings';
import { userFacingMessage } from '@/utils/userFacingError';

const APPEARANCE: { label: string; value: ThemePreference }[] = [
  { label: 'Dark', value: 'dark' }, { label: 'Light', value: 'light' }, { label: 'System', value: 'system' },
];
const COMING_SOON = 'Coming soon.';
type ProfileDraft = { displayName: string; targetRole: ProfileDetails['targetRole'] | null };

export default function SettingsScreen() {
  const { session } = useAuth();
  return <AccountSettings key={session?.user.id} />;
}

function AccountSettings() {
  const styles = useStyles();
  const { colors, preference, setPreference } = useAppTheme();
  const { session, signOut } = useAuth();
  const { profile, saveProfileDetails, isLoading, error: profileError, aiKeyRejected, setAiEnabled, loadSampleHistory, resetMyProgress } = useGame();
  const followUps = useFollowUps();
  const { squad, squads, error: squadError, isLoading: squadLoading, getInviteCode, leave, refresh, saveSettings } = useSquad();
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [goal, setGoal] = useState<{ squadId: string; input: string } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [defaultTimeDraft, setDefaultTimeDraft] = useState<string | null>(null);
  const [defaultTimeError, setDefaultTimeError] = useState<string | null>(null);
  const operation = useRef<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ section: string; text: string; error?: boolean } | null>(null);
  const userId = session?.user.id;
  const busyReason = busy ? 'Wait for the current change to finish.' : null;
  const profileReason = !profile ? 'Your profile is unavailable.' : busyReason;
  const weeklyGoal = goal?.squadId === squad?.id ? goal?.input : undefined;
  const memberSquads = squads.filter(({ archivedAt }) => !archivedAt);

  async function run(section: string, action: () => Promise<string | void>, fallback: string) {
    if (operation.current) return;
    operation.current = section;
    setBusy(section);
    setNotice(null);
    try {
      const text = await action();
      if (text) setNotice({ section, text });
    } catch (error) {
      setNotice({ section, text: userFacingMessage(error, fallback), error: true });
    } finally {
      operation.current = null;
      setBusy(null);
    }
  }

  function message(section: string) {
    return notice?.section === section ? (
      <Text accessibilityRole={notice.error ? 'alert' : undefined} accessibilityLiveRegion="polite"
        style={notice.error ? styles.error : styles.note}>{notice.text}</Text>
    ) : null;
  }

  function saveProfile() {
    const displayName = draft?.displayName.trim();
    const targetRole = draft?.targetRole;
    if (!displayName || !targetRole) {
      setNotice({ section: 'profile', text: 'Enter your name and choose a target role.', error: true });
      return;
    }
    void run('profile', async () => {
      await saveProfileDetails({ displayName, targetRole });
      setDraft(null);
      return 'Profile saved.';
    }, 'Could not save your profile.');
  }

  function saveGoal() {
    if (!squad || squad.ownerId !== userId || weeklyGoal === undefined) return;
    const maxSize = squad.maxSize === null ? null : String(squad.maxSize);
    void run('goals', async () => {
      const { weeklyGoal: target } = parseSquadSettings(weeklyGoal, maxSize);
      if (target === (squad.nextWeeklyGoal?.target ?? squad.weeklyRaidTarget)) {
        setGoal(null);
        return;
      }
      await saveSettings(squad.maxSize, target);
      setGoal(null);
      return 'Your squad’s new goal starts next week.';
    }, 'Could not save the weekly goal.');
  }

  function showInvite(id: string, name: string) {
    void run('squads', async () => {
      const code = squad?.id === id && squad.inviteCode ? squad.inviteCode : await getInviteCode(id);
      Alert.alert(`${name} invite code`, code);
    }, 'Could not load that invite code.');
  }

  function confirmLeave(id: string, name: string) {
    Alert.alert(`Leave ${name}?`, 'This removes you from the squad.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: () => void run('squads', async () => {
        await leave(id);
        return `You left ${name}.`;
      }, 'Could not leave that squad.') },
    ]);
  }

  function confirmReset() {
    if (!profile?.squadId) return;
    const squadId = profile.squadId;
    Alert.alert('Reset your progress?', 'This clears your recruiting logs, mission progress, XP, and badges for the selected squad. Your account and squads stay.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset progress', style: 'destructive', onPress: () => void run('data', async () => {
        await resetMyProgress();
        void refresh();
        try {
          followUps.clearReminders(squadId);
        } catch {
          return 'Progress reset. Could not clear local follow-up reminders. Restart the app to sync the reminders.';
        }
        return 'Your progress was reset.';
      }, 'Could not reset your progress.') },
    ]);
  }

  function saveDefaultTime() {
    const selected = followUpTime(defaultTimeDraft ?? '');
    if (!selected) {
      setDefaultTimeError('Enter a time like 09:30.');
      return;
    }
    void run('notifications', async () => {
      followUps.setDefaultTime(selected);
      setDefaultTimeDraft(null);
      return 'Default reminder time saved.';
    }, 'Could not save the default time. Try again.');
  }

  function changeAppearance(value: ThemePreference) {
    if (value === preference) return;
    setNotice(null);
    try {
      setPreference(value);
    } catch {
      setNotice({ section: 'appearance', text: 'Could not save your appearance. Try again.', error: true });
    }
  }

  return (
    <StackScrollView contentContainerStyle={styles.content}>
      {isLoading ? <ActivityIndicator color={colors.muted} /> : null}
      {profileError ? <Text accessibilityRole="alert" style={styles.error}>{profileError}</Text> : null}

      <Section title="Profile">
        {draft ? (
          <>
            <TextField label="Name" value={draft.displayName} onChangeText={(displayName) => setDraft({ ...draft, displayName })}
              autoCapitalize="words" autoComplete="name" editable={!busyReason} />
            <Text style={styles.note}>Target role</Text>
            <View style={styles.options}>
              {PROFILE_TARGET_ROLES.map((targetRole) => (
                <Chip key={targetRole} label={targetRole} selected={draft.targetRole === targetRole}
                  onPress={() => { if (!operation.current) setDraft({ ...draft, targetRole }); }} />
              ))}
            </View>
            <Button label="Save profile" disabledReason={busyReason} onPress={saveProfile} />
            <Button label="Cancel profile edit" variant="secondary" disabledReason={busyReason}
              onPress={() => { setDraft(null); setNotice(null); }} />
          </>
        ) : (
          <>
            <Detail label="Name" value={profile?.displayName ?? 'Not set'} />
            <Detail label="Target role" value={profile?.targetRole ?? 'Not set'} />
            <Button label="Edit profile" variant="secondary" disabledReason={profileReason}
              onPress={() => { if (profile) setDraft({ displayName: profile.displayName ?? '', targetRole: profile.targetRole }); }} />
          </>
        )}
        {message('profile')}
        <Detail label="Email · Read only" value={session?.user.email ?? 'Unavailable'} />
        <SettingsPassword disabledReason={session ? busyReason : 'Log in to change your password.'} />
      </Section>

      <Section title="Goals">
        <Detail label="Time zone · From your device" value={Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'} />
        {squad ? (
          <>
            <Detail label={`Weekly application goal · ${squad.name}`} value={`${squad.weeklyRaidTarget} this week`} />
            {squad.nextWeeklyGoal ? (
              <Text style={styles.note}>{squad.nextWeeklyGoal.target} starting {parseLocalDateString(squad.nextWeeklyGoal.weekStart).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</Text>
            ) : null}
            <Text style={styles.note}>Squad weeks start on Monday in Austin time.</Text>
            {squad.ownerId === userId ? (
              <>
                <TextField label="Goal for next week" placeholder="e.g. 10 applications" keyboardType="number-pad"
                  value={weeklyGoal ?? String(squad.nextWeeklyGoal?.target ?? squad.weeklyRaidTarget)}
                  onChangeText={(input) => setGoal({ squadId: squad.id, input })} editable={!busyReason} />
                <Button label="Save weekly goal" variant="secondary" disabledReason={busyReason} onPress={saveGoal} />
              </>
            ) : <Text style={styles.note}>Your squad owner can edit this goal.</Text>}
          </>
        ) : <Text style={styles.note}>Choose a squad to see its weekly application goal.</Text>}
        {message('goals')}
      </Section>

      <Section title="Notifications">
        <AccessibleSwitch label="Follow-up reminders" value={followUps.enabled} disabledReason={busyReason}
          onValueChange={(enabled) => void run('notifications', async () => followUps.setEnabled(enabled),
            'Could not change follow-up reminders. Try again.')} />
        {defaultTimeDraft !== null ? (
          <>
            <FollowUpTimeOptions time={defaultTimeDraft} onChange={(value) => {
              setDefaultTimeDraft(value);
              setDefaultTimeError(null);
            }} error={defaultTimeError} />
            <Button label="Save default time" onPress={saveDefaultTime} disabledReason={busyReason} />
            <Button label="Cancel time edit" variant="secondary" onPress={() => {
              setDefaultTimeDraft(null);
              setDefaultTimeError(null);
            }} />
          </>
        ) : (
          <Button label={`Default reminder time · ${followUpTimeLabel(followUps.defaultTime)}`} variant="secondary"
            disabledReason={busyReason} onPress={() => setDefaultTimeDraft(followUps.defaultTime)} />
        )}
        <FollowUpStatus allowPrompt={followUps.reminders.length > 0 || followUps.applicationReminders.length > 0} />
        {message('notifications')}
        <AccessibleSwitch label="Daily reminder" value={false} onValueChange={() => {}} disabledReason={COMING_SOON} />
        <AccessibleSwitch label="Squad activity" value={false} onValueChange={() => {}} disabledReason={COMING_SOON} />
        <AccessibleSwitch label="Weekly summary" value={false} onValueChange={() => {}} disabledReason={COMING_SOON} />
      </Section>

      <Section title="Squads">
        {squadError ? <Text accessibilityRole="alert" style={styles.error}>{squadError}</Text> : null}
        {memberSquads.length === 0 && !squadLoading ? <Text style={styles.note}>Your squads will appear here after you join one.</Text> : null}
        {memberSquads.map(({ id, name }) => (
          <View key={id} style={styles.squad}>
            <Detail label={name} value={squad?.id === id ? 'Active squad' : undefined} />
            <Button label="Show invite code" accessibilityLabel={`Show invite code for ${name}`} variant="secondary"
              disabledReason={busyReason} onPress={() => showInvite(id, name)} />
            <Button label="Leave squad" accessibilityLabel={`Leave ${name}`} variant="secondary"
              disabledReason={busyReason} onPress={() => confirmLeave(id, name)} />
          </View>
        ))}
        {message('squads')}
        {/* TODO: Add server-enforced visibility before accepting a privacy preference. */}
        <Button label="Choose what squadmates can see" variant="secondary" disabledReason={COMING_SOON} onPress={() => {}} />
      </Section>

      <Section title="Appearance">
        <View style={styles.options}>
          {APPEARANCE.map(({ label, value }) => (
            <Chip key={value} label={label} selected={preference === value} onPress={() => changeAppearance(value)} />
          ))}
        </View>
        {message('appearance')}
        <Text style={styles.note}>System follows this device’s appearance.</Text>
      </Section>

      <Section title="Data and account">
        {/* TODO: Wire the authenticated data export and account deletion endpoints. */}
        <Button label="Export my data" variant="secondary" disabledReason={COMING_SOON} onPress={() => {}} />
        <Button label="Reset my progress" variant="secondary" disabledReason={profileReason} onPress={confirmReset} />
        <Button label="Delete account · Coming soon" variant="secondary" onPress={() => {
          Alert.alert('Delete your account?', 'Account deletion is coming soon. Your account is still active.', [{ text: 'Close', style: 'cancel' }]);
        }} />
        {message('data')}
      </Section>

      <Section title="About">
        <Button label="Help and feedback" variant="secondary" onPress={() => setHelpOpen((open) => !open)} />
        {/* TODO: Add a destination for feedback submissions. */}
        {helpOpen ? (
          <Text style={styles.note}>Start with one mission on Journey, track applications in Log, and ask a teammate for reviews in Squad. Feedback submission is coming soon.</Text>
        ) : null}
        <Detail label="App version" value={Constants.expoConfig?.version ?? 'Unavailable'} />
        <Button label="Log out" variant="secondary" disabledReason={busyReason}
          onPress={() => void run('about', signOut, 'Could not log out.')} />
        {message('about')}
      </Section>

      <Section title="Personalization">
        <AccessibleSwitch label="AI personalization" value={profile?.aiEnabled ?? false} disabledReason={profileReason}
          onValueChange={(enabled) => void run('ai', () => setAiEnabled(enabled), 'Could not save your AI preference.')} />
        {message('ai')}
      </Section>

      {config.devTools ? (
        <Section title="Dev tools">
          <Text style={styles.note}>{config.ai.isConfigured ? `Provider: ${config.ai.provider} · key configured` : 'Using built-in missions · no key configured'}</Text>
          {aiKeyRejected ? <Text style={styles.error}>The AI provider rejected the configured key.</Text> : null}
          <Button label="Load sample history" variant="secondary" disabledReason={profileReason} onPress={() => {
            Alert.alert('Load sample history?', 'This adds about four weeks of sample activity.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Load', onPress: () => void run('dev', async () => {
                const loaded = await loadSampleHistory();
                void refresh();
                return loaded ? 'Sample history loaded.' : 'Sample history was already loaded.';
              }, 'Could not load sample history.') },
            ]);
          }} />
          {message('dev')}
        </Section>
      ) : null}
    </StackScrollView>
  );
}

function Detail({ label, value }: { label: string; value?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.detail}>
      <Text style={styles.label}>{label}</Text>
      {value ? <Text style={styles.note}>{value}</Text> : null}
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <Card>
      <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
      {children}
    </Card>
  );
}

const useStyles = createThemedStyles((colors) => ({
  content: { padding: spacing.xl, gap: spacing.lg },
  heading: { color: colors.text, fontSize: fontSizes.xl, fontWeight: fontWeights.bold },
  label: { color: colors.text, fontSize: fontSizes.md, fontWeight: fontWeights.semibold },
  detail: { gap: spacing.xs },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  squad: { gap: spacing.sm, paddingBottom: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  note: { color: colors.textMuted, fontSize: fontSizes.sm },
  error: { color: colors.danger, fontSize: fontSizes.sm },
}));
