// Add / edit log entry (docs/03 #12): application, coffee chat or interview, chosen by the
// `kind` route param; an `id` param edits that row instead of creating a new one. After
// saving or deleting, re-checks log_count missions (docs/04 §5) via GameContext — badges,
// recommendations and the Reward overlay come in later steps.

import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { StackScrollView } from '@/components/StackScrollView';
import { Chip } from '@/components/Chip';
import { TextField } from '@/components/TextField';
import { useAuth } from '@/context/AuthContext';
import { useGame, type XpSource } from '@/context/GameContext';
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
import { syncMyStreak } from '@/repo/xpRepo';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import { parseLocalDateString, toLocalDateString } from '@/utils/dates';
import { fetchJobPosting, jobLinkUrl } from '@/utils/fetchJobPosting';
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
  const styles = useStyles();
  const { colors, scheme } = useAppTheme();
  const { kind, id } = useLocalSearchParams<{ kind: LogEntryKind; id?: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const { recomputeLogCountMissions, processEvent, runRecommendationEngine, refreshProfile } = useGame();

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
  const [tailoringNote, setTailoringNote] = useState('');
  const [savedTailoringNote, setSavedTailoringNote] = useState<string | null>(null);
  const [status, setStatus] = useState<ApplicationStatus>('applied');
  const [isLookingUpJob, setIsLookingUpJob] = useState(false);
  const [jobLookupMessage, setJobLookupMessage] = useState<string | null>(null);
  const jobLookup = useRef<AbortController | null>(null);

  useEffect(() => () => {
    jobLookup.current?.abort();
    jobLookup.current = null;
  }, []);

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
          setTailoringNote(row.tailoringNote ?? '');
          setSavedTailoringNote(row.tailoringNote);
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

  function changeJobUrl(value: string) {
    jobLookup.current?.abort();
    jobLookup.current = null;
    setIsLookingUpJob(false);
    setJobLookupMessage(null);
    setJobUrl(value);
  }

  async function fillFromJobLink() {
    if (jobLookup.current) return;
    const url = jobLinkUrl(jobUrl);
    if (!url) {
      setJobLookupMessage('Enter a valid public job link starting with https://.');
      return;
    }

    const controller = new AbortController();
    jobLookup.current = controller;
    setIsLookingUpJob(true);
    setJobLookupMessage(null);
    const timeout = setTimeout(() => controller.abort(), 8000);
    const fallback = 'Couldn’t read the job details. You can enter the company and role yourself.';
    try {
      const details = await fetchJobPosting(url, controller.signal);
      if (jobLookup.current !== controller) return;
      if (details) {
        setCompany((current) => current.trim() ? current : details.company);
        setRole((current) => current.trim() ? current : details.role);
        setFieldErrors((current) => ({ ...current, company: '', role: '' }));
      } else {
        setJobLookupMessage(fallback);
      }
    } catch {
      if (jobLookup.current === controller) setJobLookupMessage(fallback);
    } finally {
      clearTimeout(timeout);
      if (jobLookup.current === controller) {
        jobLookup.current = null;
        setIsLookingUpJob(false);
      }
    }
  }

  function selectInterviewApplication(application: Application | null) {
    if (application && application.id !== applicationId) {
      const previousCompany = myApplications.find((row) => row.id === applicationId)?.company;
      setCompany((current) => !current.trim() || current === previousCompany ? application.company : current);
      setFieldErrors((current) => ({ ...current, company: '' }));
    }
    setApplicationId(application?.id ?? null);
  }

  function validate(): boolean {
    const errors: Record<string, string> = {};

    if (kind === 'application') {
      if (!company.trim()) errors.company = 'Enter a company.';
      if (!role.trim()) errors.role = 'Enter a role.';
      if (jobUrl.trim() && !jobLinkUrl(jobUrl)) {
        errors.jobUrl = 'Enter a valid job link starting with https://.';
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
  function recomputeAndProcessXp(logSources: XpSource[] = [], deletedActivity = false) {
    recomputeLogCountMissions()
      .catch((err) => {
        if (__DEV__) console.info('[log-entry] Could not recheck missions after saving:', err);
        return [];
      })
      .then(async (completedMissions) => {
        const missionSources = completedMissions.map((mission) => ({ kind: 'mission' as const, mission }));
        if (logSources.length > 0 || missionSources.length > 0) {
          return processEvent([...logSources, ...missionSources]);
        }
        // An edit or delete with no mission auto-completed: processEvent never runs, so
        // the recommendation engine (docs/04 §5's "any log entry added, edited or
        // deleted" trigger) needs its own direct call here.
        if (deletedActivity) await syncMyStreak(false).catch(() => undefined);
        await Promise.all([runRecommendationEngine(), refreshProfile()]);
      })
      .catch((err) => {
        if (__DEV__) console.info('[log-entry] recompute/processEvent failed after save:', err);
      });
  }

  async function handleSave() {
    if (!session) return;
    setFormError(null);
    if (!validate()) return;

    const logSources: XpSource[] = isEditing ? [] : [{ kind: 'log_entry', entryKind: kind }];
    setIsSaving(true);
    try {
      if (kind === 'application') {
        const note = tailoringNote.trim() || null;
        const input = {
          company: company.trim(),
          role: role.trim(),
          jobUrl: jobUrl.trim() || null,
          tailoringNote: note === savedTailoringNote ? undefined : note,
          appliedOn: toLocalDateString(date),
          status,
        };
        const application = isEditing && id
          ? await updateApplication(id, input)
          : await createApplication(session.user.id, input);
        if (application.status === 'rejected') {
          logSources.push({ kind: 'log_entry', entryKind: 'rejection', applicationId: application.id });
        }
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

    // The entry is saved. Handle XP through the shared reward flow after closing the modal.
    router.back();
    recomputeAndProcessXp(logSources);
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
    recomputeAndProcessXp([], true);
  }

  if (isLoading) {
    return <ActivityIndicator color={colors.textMuted} style={styles.spinner} />;
  }

  if (loadError || !Object.hasOwn(KIND_TITLE, kind)) {
    return (
      <StackScrollView contentContainerStyle={styles.content}>
        <Text style={styles.error}>{loadError ?? 'Choose an entry type from the Log tab.'}</Text>
      </StackScrollView>
    );
  }

  const dateControl = showDatePicker ? (
    <DateTimePicker
      value={date}
      mode="date"
      display={Platform.OS === 'ios' ? 'inline' : 'default'}
      themeVariant={scheme}
      onChange={handleDateChange}
      style={styles.datePicker}
    />
  ) : (
    <Button label={formatDate(date)} accessibilityLabel={`Change date. ${formatDate(date)}`} variant="secondary" onPress={() => setShowDatePicker(true)} />
  );

  return (
    <StackScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title}>
        {isEditing ? 'Edit' : 'Add'} {KIND_TITLE[kind]}
      </Text>

      {kind === 'application' ? (
        <>
          <View style={styles.field}>
            <Text style={styles.label}>Status</Text>
            <View style={styles.chipRow}>
              {APPLICATION_STATUSES.map((value) => (
                <Chip key={value} label={capitalize(value)} selected={status === value} onPress={() => setStatus(value)} />
              ))}
            </View>
          </View>
          {status === 'rejected' ? (
            <View style={styles.field}>
              <Text style={styles.reflectionTitle}>What did you learn?</Text>
              <Text style={styles.label}>
                Take a moment to think of one thing you’d keep or do differently for your next application.
              </Text>
            </View>
          ) : null}
          <View style={styles.field}>
            <TextField
              label="Job link (optional)"
              value={jobUrl}
              onChangeText={changeJobUrl}
              placeholder="https://..."
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              error={fieldErrors.jobUrl}
              accessibilityLabel="Job link (optional)"
            />
            {jobUrl.trim() && (!company.trim() || !role.trim()) ? (
              <Button label="Fill from link" variant="secondary" onPress={fillFromJobLink} loading={isLookingUpJob} />
            ) : null}
            {jobLookupMessage ? <Text accessibilityLiveRegion="polite" style={styles.label}>{jobLookupMessage}</Text> : null}
          </View>
          <TextField label="Company" value={company} onChangeText={setCompany} error={fieldErrors.company} />
          <TextField label="Role" value={role} onChangeText={setRole} error={fieldErrors.role} />
          <TextField
            label="Résumé tailoring note (optional)"
            accessibilityLabel="Résumé tailoring note (optional)"
            value={tailoringNote}
            onChangeText={setTailoringNote}
            placeholder="What did you change for this role?"
            multiline
            maxLength={300}
          />
          <View style={styles.field}>
            <Text style={styles.label}>Applied on</Text>
            {dateControl}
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
          <View style={styles.field}>
            <Text style={styles.label}>Linked application (optional)</Text>
            {isLoadingApplications ? <ActivityIndicator color={colors.textMuted} /> : null}
            {applicationsError ? <Text style={styles.error}>{applicationsError}</Text> : null}
            <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={styles.applicationRow}>
              <Chip label="None" selected={applicationId === null} onPress={() => selectInterviewApplication(null)} />
              {myApplications.map((application) => (
                <Chip
                  key={application.id}
                  label={`${application.company} · ${application.role}`}
                  selected={applicationId === application.id}
                  onPress={() => selectInterviewApplication(application)}
                />
              ))}
            </ScrollView>
          </View>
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
        </>
      ) : null}

      {formError ? <Text style={styles.error}>{formError}</Text> : null}

      <Button label="Save" onPress={handleSave} loading={isSaving} disabledReason={isDeleting ? 'This entry is being deleted.' : null} />
      {isEditing ? (
        <Button label="Delete" variant="secondary" onPress={handleDeletePress} loading={isDeleting} disabledReason={isSaving ? 'This entry is being saved.' : null} />
      ) : null}
    </StackScrollView>
  );
}

const useStyles = createThemedStyles((colors) => ({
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
  reflectionTitle: {
    color: colors.text,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.semibold,
  },
  datePicker: { alignSelf: 'center' },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  applicationRow: {
    gap: spacing.sm,
    paddingBottom: spacing.xs,
  },
  error: {
    color: colors.danger,
    fontSize: fontSizes.sm,
  },
}));
