// Add / edit log entry (docs/03 #12): application, coffee chat or interview, chosen by the
// `kind` route param; an `id` param edits that row instead of creating a new one. After
// saving or deleting, re-checks log_count missions (docs/04 §5) via GameContext — badges,
// recommendations and the Reward overlay come in later steps.

import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { TextField } from '@/components/TextField';
import { useAuth } from '@/context/AuthContext';
import { useGame } from '@/context/GameContext';
import {
  createApplication,
  createCoffeeChat,
  createInterview,
  deleteApplication,
  deleteCoffeeChat,
  deleteInterview,
  getApplication,
  getCoffeeChat,
  getInterview,
  listMyApplications,
  updateApplication,
  updateCoffeeChat,
  updateInterview,
  type Application,
  type ApplicationStatus,
  type InterviewOutcome,
  type InterviewRound,
  type LogEntryKind,
} from '@/repo/logsRepo';
import { colors, fontSizes, fontWeights, spacing } from '@/theme';
import { parseLocalDateString, toLocalDateString } from '@/utils/dates';
import { UserFacingError, userFacingMessage } from '@/utils/userFacingError';

const APPLICATION_STATUSES: ApplicationStatus[] = ['applied', 'responded', 'interviewing', 'offer', 'rejected'];
const INTERVIEW_ROUNDS: InterviewRound[] = ['screen', 'technical', 'behavioral', 'case', 'final'];
const INTERVIEW_OUTCOMES: InterviewOutcome[] = ['pending', 'passed', 'failed'];

const KIND_TITLE: Record<LogEntryKind, string> = {
  application: 'application',
  coffee_chat: 'coffee chat',
  interview: 'interview',
};

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatDate(date: Date): string {
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function LogEntryScreen() {
  const { kind, id } = useLocalSearchParams<{ kind: LogEntryKind; id?: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const { recomputeLogCountMissions, processEvent, runRecommendationEngine } = useGame();

  const isEditing = Boolean(id);

  const [isLoading, setIsLoading] = useState(isEditing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Shared date field (applied_on / chat_date / interview_date) — defaults to today.
  const [date, setDate] = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);

  // Application fields.
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [jobUrl, setJobUrl] = useState('');
  const [status, setStatus] = useState<ApplicationStatus>('applied');

  // Coffee chat fields.
  const [personName, setPersonName] = useState('');
  const [notes, setNotes] = useState('');

  // Interview fields.
  const [round, setRound] = useState<InterviewRound>('screen');
  const [outcome, setOutcome] = useState<InterviewOutcome>('pending');
  const [applicationId, setApplicationId] = useState<string | null>(null);
  const [myApplications, setMyApplications] = useState<Application[]>([]);
  const [isLoadingApplications, setIsLoadingApplications] = useState(false);
  const [applicationsError, setApplicationsError] = useState<string | null>(null);

  // The interview form's optional "linked application" list of chips.
  useEffect(() => {
    if (kind !== 'interview' || !session) return;
    let current = true;
    setIsLoadingApplications(true);
    setApplicationsError(null);
    void listMyApplications(session.user.id)
      .then((rows) => { if (current) setMyApplications(rows); })
      .catch((error) => {
        if (current) setApplicationsError(userFacingMessage(error, 'Could not load linked applications.'));
      })
      .finally(() => { if (current) setIsLoadingApplications(false); });
    return () => { current = false; };
  }, [kind, session?.user.id]);

  // Prefill the form in edit mode.
  useEffect(() => {
    if (!isEditing || !id) return;
    const entryId = id; // a plain string, so it stays narrowed inside the closure below
    let isCurrent = true;
    setIsLoading(true);
    setLoadError(null);

    async function load() {
      try {
        if (kind === 'application') {
          const row = await getApplication(entryId);
          if (!row) throw new UserFacingError('Application not found.');
          if (!isCurrent) return;
          setCompany(row.company);
          setRole(row.role);
          setJobUrl(row.jobUrl ?? '');
          setStatus(row.status);
          setDate(parseLocalDateString(row.appliedOn));
        } else if (kind === 'coffee_chat') {
          const row = await getCoffeeChat(entryId);
          if (!row) throw new UserFacingError('Coffee chat not found.');
          if (!isCurrent) return;
          setPersonName(row.personName);
          setCompany(row.company);
          setNotes(row.notes ?? '');
          setDate(parseLocalDateString(row.chatDate));
        } else if (kind === 'interview') {
          const row = await getInterview(entryId);
          if (!row) throw new UserFacingError('Interview not found.');
          if (!isCurrent) return;
          setCompany(row.company);
          setRound(row.round);
          setOutcome(row.outcome);
          setApplicationId(row.applicationId);
          setDate(parseLocalDateString(row.interviewDate));
        }
      } catch (err) {
        if (isCurrent) setLoadError(userFacingMessage(err, 'Something went wrong.'));
      } finally {
        if (isCurrent) setIsLoading(false);
      }
    }

    void load();
    return () => {
      isCurrent = false;
    };
  }, [isEditing, id, kind]);

  function handleDateChange(event: DateTimePickerEvent, selected?: Date) {
    setShowDatePicker(false);
    if (event.type !== 'dismissed' && selected) setDate(selected);
  }

  function validate(): boolean {
    const errors: Record<string, string> = {};

    if (kind === 'application') {
      if (!company.trim()) errors.company = 'Enter a company.';
      if (!role.trim()) errors.role = 'Enter a role.';
      if (jobUrl.trim() && !jobUrl.trim().startsWith('https://')) {
        errors.jobUrl = 'The link must start with https://.';
      }
    } else if (kind === 'coffee_chat') {
      if (!personName.trim()) errors.personName = "Enter the person's name.";
      if (!company.trim()) errors.company = 'Enter a company.';
    } else if (kind === 'interview') {
      if (!company.trim()) errors.company = 'Enter a company.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  /**
   * Re-checks log_count missions and runs processEvent for anything XP-worthy, now that
   * the entry itself is safely saved. Best-effort and fire-and-forget on purpose: the
   * entry already saved by the time this runs, so a failure here must not show an error
   * (the user would retry a "failed" save that actually succeeded, creating a duplicate).
   */
  function recomputeAndProcessXp(justLoggedKind?: LogEntryKind) {
    recomputeLogCountMissions()
      .then((completedMissions) => {
        const missionSources = completedMissions.map((mission) => ({ kind: 'mission' as const, mission }));
        if (justLoggedKind) {
          return processEvent([{ kind: 'log_entry', entryKind: justLoggedKind }, ...missionSources]);
        }
        if (missionSources.length > 0) {
          return processEvent(missionSources);
        }
        // An edit or delete with no mission auto-completed: processEvent never runs, so
        // the recommendation engine (docs/04 §5's "any log entry added, edited or
        // deleted" trigger) needs its own direct call here.
        return runRecommendationEngine();
      })
      .catch((err) => {
        if (__DEV__) console.info('[log-entry] recompute/processEvent failed after save:', err);
      });
  }

  async function handleSave() {
    if (!session) return;
    setFormError(null);
    if (!validate()) return;

    setIsSaving(true);
    try {
      if (kind === 'application') {
        const input = {
          company: company.trim(),
          role: role.trim(),
          jobUrl: jobUrl.trim() || null,
          appliedOn: toLocalDateString(date),
          status,
        };
        if (isEditing && id) await updateApplication(id, input);
        else await createApplication(session.user.id, input);
      } else if (kind === 'coffee_chat') {
        const input = {
          personName: personName.trim(),
          company: company.trim(),
          chatDate: toLocalDateString(date),
          notes: notes.trim() || null,
        };
        if (isEditing && id) await updateCoffeeChat(id, input);
        else await createCoffeeChat(session.user.id, input);
      } else if (kind === 'interview') {
        const input = {
          applicationId,
          company: company.trim(),
          interviewDate: toLocalDateString(date),
          round,
          outcome,
        };
        if (isEditing && id) await updateInterview(id, input);
        else await createInterview(session.user.id, input);
      }
    } catch (err) {
      setFormError(userFacingMessage(err, 'Something went wrong. Please try again.'));
      setIsSaving(false);
      return;
    }

    // The entry is saved — leave the modal, then handle XP (docs/05 §2's per-entry
    // amount is only for *logging* a new entry, not editing one) as best-effort.
    router.back();
    recomputeAndProcessXp(isEditing ? undefined : kind);
  }

  function handleDeletePress() {
    Alert.alert('Delete this entry?', "This can't be undone.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: handleDeleteConfirmed },
    ]);
  }

  async function handleDeleteConfirmed() {
    if (!id) return;
    setFormError(null);
    setIsDeleting(true);
    try {
      if (kind === 'application') await deleteApplication(id);
      else if (kind === 'coffee_chat') await deleteCoffeeChat(id);
      else if (kind === 'interview') await deleteInterview(id);
    } catch (err) {
      setFormError(userFacingMessage(err, 'Something went wrong. Please try again.'));
      setIsDeleting(false);
      return;
    }

    // Deleted — leave the modal, then re-check mission progress as best-effort (a delete
    // never awards XP, but it can change a log_count mission's count).
    router.back();
    recomputeAndProcessXp();
  }

  if (isLoading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <ActivityIndicator color={colors.accent} style={styles.spinner} />
      </SafeAreaView>
    );
  }

  if (loadError || !Object.hasOwn(KIND_TITLE, kind)) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Text style={styles.errorNotice}>{loadError ?? 'Choose an entry type from the Log tab.'}</Text>
      </SafeAreaView>
    );
  }

  const dateControl = showDatePicker ? (
    <DateTimePicker
      value={date}
      mode="date"
      display={Platform.OS === 'ios' ? 'inline' : 'default'}
      onChange={handleDateChange}
      style={styles.datePicker}
    />
  ) : (
    <Button label={formatDate(date)} variant="secondary" onPress={() => setShowDatePicker(true)} />
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.content}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>
          {isEditing ? 'Edit' : 'Add'} {KIND_TITLE[kind]}
        </Text>

        {kind === 'application' ? (
          <>
            <TextField label="Company" value={company} onChangeText={setCompany} error={fieldErrors.company} />
            <TextField label="Role" value={role} onChangeText={setRole} error={fieldErrors.role} />
            <TextField
              label="Job link (optional)"
              value={jobUrl}
              onChangeText={setJobUrl}
              placeholder="https://..."
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              error={fieldErrors.jobUrl}
            />
            <View style={styles.field}>
              <Text style={styles.label}>Applied on</Text>
              {dateControl}
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Status</Text>
              <View style={styles.chipRow}>
                {APPLICATION_STATUSES.map((value) => (
                  <Chip key={value} label={capitalize(value)} selected={status === value} onPress={() => setStatus(value)} />
                ))}
              </View>
            </View>
          </>
        ) : null}

        {kind === 'coffee_chat' ? (
          <>
            <TextField
              label="Person's name"
              value={personName}
              onChangeText={setPersonName}
              error={fieldErrors.personName}
            />
            <TextField label="Company" value={company} onChangeText={setCompany} error={fieldErrors.company} />
            <View style={styles.field}>
              <Text style={styles.label}>Date</Text>
              {dateControl}
            </View>
            <TextField label="Notes (optional)" value={notes} onChangeText={setNotes} multiline />
          </>
        ) : null}

        {kind === 'interview' ? (
          <>
            <TextField label="Company" value={company} onChangeText={setCompany} error={fieldErrors.company} />
            <View style={styles.field}>
              <Text style={styles.label}>Date</Text>
              {dateControl}
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Round</Text>
              <View style={styles.chipRow}>
                {INTERVIEW_ROUNDS.map((value) => (
                  <Chip key={value} label={capitalize(value)} selected={round === value} onPress={() => setRound(value)} />
                ))}
              </View>
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Outcome</Text>
              <View style={styles.chipRow}>
                {INTERVIEW_OUTCOMES.map((value) => (
                  <Chip
                    key={value}
                    label={capitalize(value)}
                    selected={outcome === value}
                    onPress={() => setOutcome(value)}
                  />
                ))}
              </View>
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Linked application (optional)</Text>
              {isLoadingApplications ? <ActivityIndicator color={colors.accent} /> : null}
              {applicationsError ? <Text style={styles.error}>{applicationsError}</Text> : null}
              <View style={styles.chipRow}>
                <Chip label="None" selected={applicationId === null} onPress={() => setApplicationId(null)} />
                {myApplications.map((application) => (
                  <Chip
                    key={application.id}
                    label={`${application.company} · ${application.role}`}
                    selected={applicationId === application.id}
                    onPress={() => setApplicationId(application.id)}
                  />
                ))}
              </View>
            </View>
          </>
        ) : null}

        {formError ? <Text style={styles.error}>{formError}</Text> : null}

        <Button label="Save" onPress={handleSave} loading={isSaving} disabled={isDeleting} />
        {isEditing ? (
          <Button label="Delete" variant="secondary" onPress={handleDeletePress} loading={isDeleting} disabled={isSaving} />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  spinner: {
    flex: 1,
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
  error: {
    color: colors.danger,
    fontSize: fontSizes.sm,
  },
  errorNotice: {
    padding: spacing.xl,
    color: colors.danger,
    fontSize: fontSizes.sm,
  },
});
