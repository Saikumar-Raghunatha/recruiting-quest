// Onboarding (docs/03 #4): display name, target role, target date, hours/week. On
// "Start my quest" this creates the profile row and the starting missions, then goes to
// Squad setup.

import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { TextField } from '@/components/TextField';
import { useAuth } from '@/context/AuthContext';
import { createBaseMissions } from '@/repo/missionsRepo';
import { createProfile, type NewProfileInput } from '@/repo/profilesRepo';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import { toLocalDateString } from '@/utils/dates';
import { userFacingMessage } from '@/utils/userFacingError';

const TARGET_ROLES: NewProfileInput['targetRole'][] = [
  'Data Analyst',
  'Data Scientist',
  'Product Analyst',
  'Other',
];

const MIN_WEEKLY_HOURS = 1;
const MAX_WEEKLY_HOURS = 40;
const DEFAULT_WEEKLY_HOURS = 8;

function tomorrow(): Date {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return date;
}

function formatDate(date: Date): string {
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function OnboardingScreen() {
  const styles = useStyles();
  const { scheme } = useAppTheme();
  const router = useRouter();
  const { session } = useAuth();

  const [displayName, setDisplayName] = useState('');
  const [targetRole, setTargetRole] = useState<NewProfileInput['targetRole'] | null>(null);
  const [targetDate, setTargetDate] = useState<Date | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [weeklyHours, setWeeklyHours] = useState(DEFAULT_WEEKLY_HOURS);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function handleDateChange(event: DateTimePickerEvent, selectedDate?: Date) {
    setShowDatePicker(false);
    if (event.type !== 'dismissed' && selectedDate) setTargetDate(selectedDate);
  }

  async function handleStartQuest() {
    setError(null);

    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setError('Enter your name.');
      return;
    }
    if (!targetRole) {
      setError('Pick a target role.');
      return;
    }
    if (!targetDate) {
      setError('Pick a target date.');
      return;
    }
    if (!session) {
      setError('Something went wrong. Please try again.');
      return;
    }

    setIsSubmitting(true);
    try {
      await createProfile({
        id: session.user.id,
        displayName: trimmedName,
        targetRole,
        targetDate: toLocalDateString(targetDate),
        weeklyHours,
      });
      await createBaseMissions(session.user.id);
      router.replace('/(setup)/squad-setup');
    } catch (err) {
      setError(userFacingMessage(err, 'Something went wrong. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.content}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Start your quest</Text>

        <TextField
          label="Display name"
          value={displayName}
          onChangeText={setDisplayName}
          placeholder="How your squad will see you"
          autoCapitalize="words"
        />

        <View style={styles.field}>
          <Text style={styles.label}>Target role</Text>
          <View style={styles.chipRow}>
            {TARGET_ROLES.map((role) => (
              <Chip key={role} label={role} selected={targetRole === role} onPress={() => setTargetRole(role)} />
            ))}
          </View>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Target date</Text>
          <Button
            label={targetDate ? formatDate(targetDate) : 'Select a date'}
            accessibilityLabel={targetDate ? `Change target date. ${formatDate(targetDate)}` : 'Choose target date'}
            variant="secondary"
            onPress={() => setShowDatePicker(true)}
          />
          {showDatePicker && (
            <DateTimePicker
              value={targetDate ?? tomorrow()}
              mode="date"
              display={Platform.OS === 'ios' ? 'inline' : 'default'}
              themeVariant={scheme}
              style={styles.datePicker}
              minimumDate={tomorrow()}
              onChange={handleDateChange}
            />
          )}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Hours per week</Text>
          <View style={styles.stepperRow}>
            <Button
              label="−"
              accessibilityLabel="Decrease weekly hours"
              variant="secondary"
              onPress={() => setWeeklyHours((hours) => Math.max(MIN_WEEKLY_HOURS, hours - 1))}
              disabledReason={weeklyHours <= MIN_WEEKLY_HOURS ? 'Minimum 1 hour.' : null}
            />
            <Text style={styles.stepperValue}>{weeklyHours} hrs/week</Text>
            <Button
              label="+"
              accessibilityLabel="Increase weekly hours"
              variant="secondary"
              onPress={() => setWeeklyHours((hours) => Math.min(MAX_WEEKLY_HOURS, hours + 1))}
              disabledReason={weeklyHours >= MAX_WEEKLY_HOURS ? 'Maximum 40 hours.' : null}
            />
          </View>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Button label="Start my quest" onPress={handleStartQuest} loading={isSubmitting} />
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
    gap: spacing.lg,
    padding: spacing.xl,
  },
  title: {
    color: colors.text,
    fontSize: fontSizes.xxl,
    fontWeight: fontWeights.bold,
  },
  field: {
    gap: spacing.sm,
  },
  label: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
  },
  datePicker: { alignSelf: 'center' },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  stepperValue: {
    flex: 1,
    textAlign: 'center',
    color: colors.text,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.semibold,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    paddingVertical: spacing.sm,
  },
  error: {
    color: colors.danger,
    fontSize: fontSizes.sm,
  },
}));
