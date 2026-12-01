// Add / edit log entry (docs/03 #12): application, coffee chat or interview, chosen by the
// `kind` route param; an `id` param edits that row instead of creating a new one. After
// saving or deleting, re-checks log_count missions (docs/04 §5) via GameContext — badges,
// recommendations and the Reward overlay come in later steps.

import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import * as Clipboard from 'expo-clipboard';
import storage from 'expo-sqlite/kv-store';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Alert, Keyboard, Linking, Platform, ScrollView, Text, View, type TextInput, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { Button } from '@/components/Button';
import { FollowUpReminderField } from '@/components/FollowUpReminderField';
import { FollowUpStatus } from '@/components/FollowUpStatus';
import { SponsorshipCompanyBadge } from '@/components/SponsorshipCompanyBadge';
import { StackScrollView } from '@/components/StackScrollView';
import { Chip } from '@/components/Chip';
import { TextField } from '@/components/TextField';
import { useAuth } from '@/context/AuthContext';
import { useFollowUps } from '@/context/FollowUpContext';
import { useSquad } from '@/context/SquadContext';
import { useGame, type RewardPayload, type XpSource } from '@/context/GameContext';
import { applicationSources, jobLink, validateApplication, type ApplicationSource } from '@/game/application';
import { runWithSaveLock } from '@/game/logDuplicates';
import { followUpPrompt, followUpTimeLabel, followUpTimeOf, localFollowUp } from '@/game/followUp';
import {
  INTERVIEW_ROUND_LABELS, interviewReminderTime, type InterviewFormat, type InterviewPrep, type InterviewRound,
} from '@/game/interview';
import { coffeeChatOrigins, emptyCoffeeChat, parseCoffeeChatDraft, validateCoffeeChat, type CoffeeChatFields } from '@/game/coffeeChat';
import {
  createInterview,
  deleteApplication,
  deleteCoffeeChat,
  deleteInterview,
  DuplicateApplicationError,
  DuplicateCoffeeChatError,
  getApplication,
  getCoffeeChat,
  getInterview,
  listMyApplications,
  saveApplication,
  updateApplicationFollowUp,
  saveCoffeeChat,
  updateInterview,
  type Application,
  type ApplicationInput,
  type ApplicationStatus,
  type CoffeeChat,
  type Interview,
  type InterviewNotes,
  type InterviewOutcome,
  type LogEntryKind,
} from '@/repo/logsRepo';
import { syncMyStreak } from '@/repo/xpRepo';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import { parseLocalDateString, toLocalDateString } from '@/utils/dates';
import { fetchJobPosting, jobLinkUrl } from '@/utils/fetchJobPosting';
import { UserFacingError, userFacingMessage } from '@/utils/userFacingError';

const APPLICATION_STATUSES: ApplicationStatus[] = ['applied', 'responded', 'interviewing', 'offer', 'rejected'];
const APPLICATION_CELEBRATIONS: Partial<Record<ApplicationStatus, string>> = {
  interviewing: 'You landed an interview!',
  offer: 'Congratulations on your offer!',
};
const INTERVIEW_ROUNDS = Object.keys(INTERVIEW_ROUND_LABELS) as InterviewRound[];
const INTERVIEW_FORMATS: { label: string; value: InterviewFormat }[] = [
  { label: 'Phone', value: 'phone' }, { label: 'Video', value: 'video' }, { label: 'Onsite', value: 'onsite' },
];
const INTERVIEW_PREP_CHOICES: { label: string; value: InterviewPrep | null }[] = [
  { label: 'Off', value: null }, { label: '1 day before', value: 'day' },
  { label: '2 hours before', value: 'hours' }, { label: 'Both', value: 'both' },
];
const INTERVIEW_REFLECTION_FIELDS = [
  ['struggled', 'A question I struggled with'],
  ['story', 'A story or example I used'],
  ['differently', "What I'd do differently"],
] as const;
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

type LogEntryParams = { kind: LogEntryKind; id?: string; missionId?: string; reminder?: string; interviewSquad?: string };
type ApplicationSuccess = { title: string; celebration?: string; xp?: number; reward?: RewardPayload; pending: boolean };
type ChatSuccess = { xp?: number; progress?: string; reward?: RewardPayload; pending: boolean };

export default function LogEntryRoute() {
  const params = useLocalSearchParams<LogEntryParams>();
  const { session } = useAuth();
  const { profile } = useGame();
  const { squads } = useSquad();
  const linkedSquad = params.kind === 'interview' && params.id
    ? squads.find((squad) => squad.id === params.interviewSquad && !squad.archivedAt)?.id : undefined;
  const squadId = linkedSquad ?? profile?.squadId;
  if (!squadId) return null;
  return <LogEntryScreen key={JSON.stringify([session?.user.id, squadId, params.kind, params.id])}
    {...params} squadId={squadId} />;
}

function LogEntryScreen({ kind, id, missionId, reminder, squadId }: LogEntryParams & { squadId: string }) {
  const styles = useStyles();
  const { colors, scheme } = useAppTheme();
  const router = useRouter();
  const { session } = useAuth();
  const { missions, recomputeLogCountMissions, processEvent, runRecommendationEngine, refreshProfile, getLogCountProgress } = useGame();

  const {
    reminders, enabled: followUpsEnabled, defaultTime, askPermission, updateReminder, removeReminder, markDone,
    syncApplicationReminder, syncInterviewReminder, refreshSavedChats,
  } = useFollowUps();
  const { squad, squads } = useSquad();
  const [taggedSquads, setTaggedSquads] = useState([squadId]);
  const squadOptions = squads.filter((item) => !item.archivedAt);
  const isEditing = Boolean(id);

  const [isLoading, setIsLoading] = useState(isEditing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const isMutating = useRef(false);
  const savedOnce = useRef(false);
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
  const [savedApplication, setSavedApplication] = useState<Application | null>(null);
  const [source, setSource] = useState<ApplicationSource | null>(null);
  const [contact, setContact] = useState('');
  const [deadline, setDeadline] = useState<string | null>(null);
  const [showDeadlinePicker, setShowDeadlinePicker] = useState(false);
  const [applicationFollowUpAt, setApplicationFollowUpAt] = useState<string | null>(null);
  const [applicationFollowUpDone, setApplicationFollowUpDone] = useState(false);
  const [applicationSuccess, setApplicationSuccess] = useState<ApplicationSuccess | null>(null);
  const [status, setStatus] = useState<ApplicationStatus>('applied');
  const [isLookingUpJob, setIsLookingUpJob] = useState(false);
  const [jobLookupMessage, setJobLookupMessage] = useState<string | null>(null);
  const jobLookup = useRef<AbortController | null>(null);

  useEffect(() => () => {
    jobLookup.current?.abort();
    jobLookup.current = null;
  }, []);

  // Coffee chat fields.
  const draftKey = kind === 'coffee_chat' && !isEditing && session
    ? `coffee-chat-draft:${session.user.id}` : null;
  const [initialDraft] = useState(() => {
    try {
      return { fields: (draftKey && parseCoffeeChatDraft(storage.getItemSync(draftKey))) || emptyCoffeeChat(), error: null };
    } catch {
      return { fields: emptyCoffeeChat(), error: 'Could not restore your draft on this device.' };
    }
  });
  const [coffeeChat, setCoffeeChat] = useState(initialDraft.fields);
  const [savedChat, setSavedChat] = useState<CoffeeChat | null>(null);
  const [draftError, setDraftError] = useState(initialDraft.error as string | null);
  const [reminderNotice, setReminderNotice] = useState<string | null>(null);
  const [isMarkingDone, setIsMarkingDone] = useState(false);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const reminderAt = isEditing ? reminders.find((row) => row.chatId === id)?.at : coffeeChat.remindAt;
  const [chatSuccess, setChatSuccess] = useState<ChatSuccess | null>(null);
  const formScroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollOffset = useRef(0);
  const nameInput = useRef<ComponentRef<typeof TextInput>>(null);
  const companyInput = useRef<ComponentRef<typeof TextInput>>(null);
  const roleInput = useRef<ComponentRef<typeof TextInput>>(null);
  const notesInput = useRef<ComponentRef<typeof TextInput>>(null);
  const jobLinkInput = useRef<ComponentRef<typeof TextInput>>(null);
  const contactInput = useRef<ComponentRef<typeof TextInput>>(null);

  function rememberScrollOffset(event: NativeSyntheticEvent<NativeScrollEvent>) {
    scrollOffset.current = event.nativeEvent.contentOffset.y;
  }

  function keepInputVisible(input: ComponentRef<typeof TextInput> | null) {
    // The native inset handles the initial keyboard frame. A Next key can focus a
    // different field without changing that frame.
    const keyboard = Keyboard.metrics();
    if (Platform.OS !== 'ios' || !keyboard || !input) return;
    input.measureInWindow((_x, y, _width, height) => {
      const overlap = y + height + spacing.md - keyboard.screenY;
      if (input.isFocused() && overlap > 0) {
        formScroll.current?.scrollTo({ y: scrollOffset.current + overlap });
      }
    });
  }

  function changeCoffeeChat<K extends keyof CoffeeChatFields>(field: K, value: CoffeeChatFields[K]) {
    const next = { ...coffeeChat, [field]: value };
    setCoffeeChat(next);
    setFieldErrors((current) => field === 'chatDate'
      ? { ...current, chatDate: '', personName: '' }
      : { ...current, [field]: '' });
    if (!draftKey) return;
    try {
      storage.setItemSync(draftKey, JSON.stringify(next));
      setDraftError(null);
    } catch {
      setDraftError('Could not autosave your draft on this device.');
    }
  }

  // Interview fields.
  const [round, setRound] = useState<InterviewRound | null>(null);
  const [interviewTime, setInterviewTime] = useState<string | null>(null);
  const [showInterviewTimePicker, setShowInterviewTimePicker] = useState(false);
  const [interviewPrep, setInterviewPrep] = useState<InterviewPrep | null>(null);
  const [interviewNotes, setInterviewNotes] = useState<InterviewNotes>({});
  const [savedInterview, setSavedInterview] = useState<Interview | null>(null);

  function setInterviewNote<Key extends keyof InterviewNotes>(key: Key, value: InterviewNotes[Key]) {
    setInterviewNotes((current) => ({ ...current, [key]: value }));
  }

  function setInterviewQuestion(index: number, value: string) {
    setInterviewNotes((current) => {
      const questions: [string, string, string] = current.questions ? [...current.questions] : ['', '', ''];
      questions[index] = value;
      return { ...current, questions };
    });
  }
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
    void listMyApplications(session.user.id, squadId)
      .then((rows) => { if (current) setMyApplications(rows); })
      .catch((error) => {
        if (current) setApplicationsError(userFacingMessage(error, 'Could not load linked applications.'));
      })
      .finally(() => { if (current) setIsLoadingApplications(false); });
    return () => { current = false; };
  }, [kind, session?.user.id, squadId]);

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
          const row = await getApplication(entryId, squadId);
          if (!row) throw new UserFacingError('Application not found.');
          if (!isCurrent) return;
          setSavedApplication(row);
          setCompany(row.company);
          setRole(row.role);
          setJobUrl(row.jobLink ?? '');
          setTailoringNote(row.tailoringNote ?? '');
          setSource(row.source);
          setContact(row.contact ?? '');
          setDeadline(row.deadline);
          setApplicationFollowUpAt(row.followUpAt);
          setApplicationFollowUpDone(row.followUpDone);
          setStatus(row.status);
          setDate(parseLocalDateString(row.appliedOn));
        } else if (kind === 'coffee_chat') {
          const row = await getCoffeeChat(entryId, squadId);
          if (!row) throw new UserFacingError('Coffee chat not found.');
          if (!isCurrent) return;
          setSavedChat(row);
          setCoffeeChat({
            personName: row.personName, company: row.company, chatDate: row.chatDate,
            role: row.role ?? '', notes: row.notes ?? '', howWeMet: row.howWeMet,
            followUpDate: row.followUpDate, thankYouSent: row.thankYouSent,
          });
        } else if (kind === 'interview') {
          const row = await getInterview(entryId, squadId);
          if (!row) throw new UserFacingError('Interview not found.');
          if (!isCurrent) return;
          setCompany(row.company);
          setRole(row.role);
          setRound(row.round);
          setInterviewTime(row.interviewTime);
          setInterviewPrep(row.prep);
          setInterviewNotes(row.notes);
          setSavedInterview(row);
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
  }, [isEditing, id, kind, squadId]);

  function handleDateChange(event: DateTimePickerEvent, selected?: Date) {
    setShowDatePicker(false);
    if (event.type === 'dismissed' || !selected) return;
    if (kind === 'coffee_chat') changeCoffeeChat('chatDate', toLocalDateString(selected));
    else {
      setDate(selected);
      if (kind === 'application') clearFieldError('appliedOn');
    }
  }

  function setChatReminder(date: Date) {
    if (isMutating.current) return;
    try {
      const at = date.toISOString();
      if (savedChat) updateReminder(savedChat, at);
      else changeCoffeeChat('remindAt', at);
      setReminderNotice(null);
      void askPermission();
    } catch {
      setReminderNotice('Could not save this reminder on the device. Try again.');
    }
  }

  function clearChatReminder() {
    if (isMutating.current) return;
    try {
      if (savedChat) removeReminder(savedChat.id);
      else changeCoffeeChat('remindAt', undefined);
      setReminderNotice(null);
    } catch {
      setReminderNotice('Could not remove this reminder. Try again.');
    }
  }

  async function markChatDone() {
    if (!savedChat || isMutating.current) return;
    isMutating.current = true;
    setIsMarkingDone(true);
    setReminderNotice(null);
    try {
      await markDone(squadId, savedChat.id);
      setSavedChat({ ...savedChat, thankYouSent: true });
      setCoffeeChat((current) => ({ ...current, thankYouSent: true }));
    } catch (error) {
      setReminderNotice(userFacingMessage(error, 'Could not finish updating this reminder. Try again.'));
    } finally {
      isMutating.current = false;
      setIsMarkingDone(false);
    }
  }

  async function copyFollowUp(text: string) {
    try {
      const copied = await Clipboard.setStringAsync(text);
      setCopyNotice(copied ? 'Follow-up draft copied.' : 'Could not copy the draft.');
    } catch {
      setCopyNotice('Could not copy the draft.');
    }
  }

  function clearFieldError(field: string) {
    setFieldErrors((current) => current[field] ? { ...current, [field]: '' } : current);
  }

  async function changeApplicationReminder(at: string | null, done: boolean) {
    if (isMutating.current) return;
    setReminderNotice(null);
    if (savedApplication) {
      isMutating.current = true;
      setIsMarkingDone(true);
      try {
        await updateApplicationFollowUp(savedApplication.id, squadId, at, done);
        const updated = { ...savedApplication, followUpAt: at, followUpDone: done };
        setSavedApplication(updated);
        syncApplicationReminder(updated.id, updated);
      } catch (error) {
        setReminderNotice(userFacingMessage(error, 'Could not update this reminder. Try again.'));
        return;
      } finally {
        isMutating.current = false;
        setIsMarkingDone(false);
      }
    }
    setApplicationFollowUpAt(at);
    setApplicationFollowUpDone(done);
    if (at && !done) void askPermission();
  }

  async function openApplicationJobLink() {
    const link = savedApplication?.jobLink && jobLink(savedApplication.jobLink).value;
    if (!link) return;
    try {
      await Linking.openURL(link);
    } catch {
      setFormError('Could not open this job link.');
    }
  }

  function changeJobUrl(value: string) {
    jobLookup.current?.abort();
    jobLookup.current = null;
    setIsLookingUpJob(false);
    setJobLookupMessage(null);
    setJobUrl(value);
    clearFieldError('jobLink');
  }

  async function fillFromJobLink() {
    if (jobLookup.current) return;
    const link = jobLink(jobUrl);
    const url = link.value ? jobLinkUrl(link.value) : null;
    if (!url) {
      setFieldErrors((current) => ({ ...current, jobLink: link.error ?? 'Enter a valid HTTPS job link.' }));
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
      const previous = myApplications.find((row) => row.id === applicationId);
      if (!company.trim() || company === previous?.company) {
        setCompany(application.company);
        clearFieldError('company');
      }
      if (!role.trim() || role === previous?.role) {
        setRole(application.role);
        clearFieldError('role');
      }
    }
    setApplicationId(application?.id ?? null);
  }

  function validate(): boolean {
    const errors: Record<string, string> = {};

    if (kind === 'application') {
      Object.assign(errors, validateApplication({ company, role, appliedOn: toLocalDateString(date), jobLink: jobUrl }));
    } else if (kind === 'coffee_chat') {
      Object.assign(errors, validateCoffeeChat(coffeeChat));
    } else if (kind === 'interview') {
      if (!company.trim()) errors.company = 'Enter a company.';
      if (!role.trim()) errors.role = 'Enter a role.';
      if (!round) errors.round = 'Choose a round type.';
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
  function recomputeAndProcessXp(targetSquad: string, logSources: XpSource[] = [], deletedActivity = false, onReward?: (reward: RewardPayload) => void) {
    return recomputeLogCountMissions(targetSquad)
      .catch((err) => {
        if (__DEV__) console.info('[log-entry] Could not recheck missions after saving:', err);
        return [];
      })
      .then(async (completedMissions) => {
        const missionSources = completedMissions.map((mission) => ({ kind: 'mission' as const, mission }));
        if (logSources.length > 0 || missionSources.length > 0) {
          return processEvent([...logSources, ...missionSources], targetSquad, onReward);
        }
        // An edit or delete with no mission auto-completed: processEvent never runs, so
        // the recommendation engine (docs/04 §5's "any log entry added, edited or
        // deleted" trigger) needs its own direct call here.
        if (deletedActivity) await syncMyStreak(targetSquad, false).catch(() => undefined);
        await Promise.all([runRecommendationEngine(targetSquad), refreshProfile()]);
        return 0;
      })
      .catch((err) => {
        if (__DEV__) console.info('[log-entry] recompute/processEvent failed after save:', err);
        return undefined;
      });
  }

  async function showCoffeeChatSuccess(logSources: XpSource[]) {
    setChatSuccess({ pending: true });
    const mission = missions.find((item) => item.id === missionId && item.logKind === 'coffee_chat')
      ?? missions.find((item) => item.templateKey === 'S2_COFFEE_CHATS_3');
    const progressRequest = mission ? getLogCountProgress(mission)
      .then(({ count }) => `${mission.title} · ${count} of ${mission.targetCount} logged`)
      .catch(() => undefined) : undefined;
    const rewardRequest = recomputeAndProcessXp(squadId, logSources, false, (reward) => {
      setChatSuccess((current) => ({ ...current, pending: true, reward }));
    });
    const [xp, progress] = await Promise.all([rewardRequest, progressRequest]);
    setChatSuccess((current) => ({ ...current, pending: false, xp, progress }));
  }

  async function saveWithDuplicateConfirmation<T>(save: (allowDuplicate: boolean) => Promise<T>): Promise<T | null> {
    try {
      return await save(false);
    } catch (error) {
      if (!(error instanceof DuplicateApplicationError || error instanceof DuplicateCoffeeChatError)) throw error;
      const accepted = await new Promise<boolean>((resolve) => {
        Alert.alert(error.message, undefined, [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: error instanceof DuplicateCoffeeChatError ? 'Add anyway' : 'Save anyway', onPress: () => resolve(true) },
        ], { cancelable: true, onDismiss: () => resolve(false) });
      });
      return accepted ? save(true) : null;
    }
  }

  function processOtherSquads(
    ids: string[], awards: Record<string, number>, qualifiesForStreak: boolean,
  ) {
    const active = new Set(squadOptions.map(({ id }) => id));
    for (const target of ids) {
      if (target !== squadId && active.has(target)) {
        const sources: XpSource[] = qualifiesForStreak || awards[target]
          ? [{ kind: 'log_entry', xp: awards[target] ?? 0, qualifiesForStreak }] : [];
        void recomputeAndProcessXp(target, sources);
      }
    }
  }

  async function handleSave() {
    if (!session || isMutating.current || savedOnce.current) return;
    setFormError(null);
    if (!isEditing && kind !== 'interview' && taggedSquads.length === 0) {
      setFormError('Choose at least one squad.');
      return;
    }
    if (!validate()) {
      if (kind === 'coffee_chat' || kind === 'application') {
        Keyboard.dismiss();
        formScroll.current?.scrollTo({ y: 0 });
      }
      return;
    }
    await runWithSaveLock(isMutating, submitEntry);
  }

  async function submitEntry() {
    const logSources: XpSource[] = [];
    Keyboard.dismiss();
    setIsSaving(true);
    let submittedDraft: string | null = null;
    let savedCoffeeChat: CoffeeChat | undefined;
    try {
      if (kind === 'application') {
        const input: ApplicationInput = {
          company, role, jobLink: jobLink(jobUrl).value ?? null, tailoringNote,
          appliedOn: toLocalDateString(date), status, source, contact, deadline,
          followUpAt: applicationFollowUpAt, followUpDone: applicationFollowUpDone,
        };
        const saved = await saveWithDuplicateConfirmation((allow) => saveApplication(id ?? null, input, allow, squadId, isEditing ? null : taggedSquads));
        if (!saved) { setIsSaving(false); return; }
        savedOnce.current = true;
        const { application, total, statusChanged, xpBySquad } = saved;
        const xp = xpBySquad[squadId] ?? 0;
        if (application.squadIds.includes(squadId) && (!isEditing || xp > 0)) {
          logSources.push({ kind: 'log_entry', xp, qualifiesForStreak: !isEditing });
        }
        processOtherSquads(application.squadIds, xpBySquad, !isEditing);
        syncApplicationReminder(application.id, application);
        const celebration = statusChanged ? APPLICATION_CELEBRATIONS[application.status] : undefined;
        const confirmation = { title: isEditing ? 'Application updated' : total > 0 ? `Application ${total} logged` : 'Application logged', celebration };
        setApplicationSuccess({ ...confirmation, pending: true });
        const logXp = await recomputeAndProcessXp(squadId, logSources, false, (reward) => {
          setApplicationSuccess((current) => current && { ...current, reward });
        });
        setApplicationSuccess((current) => current && {
          ...current, pending: false, xp: logXp ?? (xp || undefined),
        });
        return;
      } else if (kind === 'coffee_chat') {
        if (draftKey) {
          try {
            submittedDraft = storage.getItemSync(draftKey);
          } catch {
            setDraftError('Could not read the draft on this device.');
          }
        }
        const saved = await saveWithDuplicateConfirmation((allow) => saveCoffeeChat(id ?? null, coffeeChat, allow, squadId, isEditing ? null : taggedSquads));
        if (!saved) { setIsSaving(false); return; }
        savedOnce.current = true;
        savedCoffeeChat = saved.coffeeChat;
        if (!isEditing && savedCoffeeChat.squadIds.includes(squadId)) {
          logSources.push({ kind: 'log_entry', xp: saved.xpBySquad[squadId] ?? 0, qualifiesForStreak: true });
        }
        processOtherSquads(savedCoffeeChat.squadIds, saved.xpBySquad, !isEditing);
      } else if (kind === 'interview' && round) {
        const interviewDate = toLocalDateString(date);
        const unchangedSchedule = savedInterview && savedInterview.interviewDate === interviewDate
          && savedInterview.interviewTime === interviewTime
          && (interviewTime !== null || Boolean(savedInterview.prep) === Boolean(interviewPrep));
        const reminderAt = unchangedSchedule ? savedInterview.reminderAt
          : interviewReminderTime(date, interviewTime, defaultTime, interviewPrep);
        const input = {
          applicationId,
          company: company.trim(),
          role: role.trim(),
          interviewDate,
          interviewTime,
          round,
          outcome,
          prep: interviewPrep,
          reminderAt,
          notes: { ...interviewNotes, evidenceLink: interviewNotes.evidenceLink?.trim() || undefined },
        };
        let interview: Interview;
        if (isEditing && id) {
          interview = await updateInterview(id, squadId, input);
        } else {
          const result = await createInterview(squadId, input);
          interview = result.interview;
          logSources.push({ kind: 'log_entry', xp: result.xp, qualifiesForStreak: true });
        }
        savedOnce.current = true;
        syncInterviewReminder(interview.id, interview);
        if (reminderAt && Date.parse(reminderAt) > Date.now() && followUpsEnabled) void askPermission();
      }
    } catch (err) {
      setFormError(userFacingMessage(err, 'Something went wrong. Please try again.'));
      setIsSaving(false);
      return;
    }

    if (savedCoffeeChat) {
      try {
        const at = isEditing ? undefined : coffeeChat.remindAt;
        if (at && Date.parse(at) <= Date.now()) {
          setReminderNotice('This reminder is overdue. Open the saved chat in Log to choose a new time.');
        }
        updateReminder(savedCoffeeChat, at);
      } catch {
        setReminderNotice('Coffee chat saved. Open it from Log to set the reminder again.');
      }
      if (draftKey && submittedDraft !== null) {
        try {
          // Another form may have autosaved after this one closed during the request.
          if (storage.getItemSync(draftKey) === submittedDraft) storage.removeItemSync(draftKey);
          setDraftError(null);
        } catch {
          setDraftError('Could not clear the saved draft on this device.');
        }
      }
      void showCoffeeChatSuccess(logSources);
      return;
    }

    router.back();
    void recomputeAndProcessXp(squadId, logSources);
  }

  function handleDeletePress() {
    Alert.alert('Delete this entry?', "This can't be undone.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: handleDeleteConfirmed },
    ]);
  }

  async function handleDeleteConfirmed() {
    if (!id || isMutating.current) return;
    isMutating.current = true;
    setFormError(null);
    setIsDeleting(true);
    let removed = false;
    try {
      if (kind === 'application') removed = await deleteApplication(id, squadId);
      else if (kind === 'coffee_chat') removed = await deleteCoffeeChat(id, squadId);
      else if (kind === 'interview') removed = await deleteInterview(id, squadId);
    } catch (err) {
      setFormError(userFacingMessage(err, 'Something went wrong. Please try again.'));
      isMutating.current = false;
      setIsDeleting(false);
      return;
    }

    if (kind === 'interview' && removed) syncInterviewReminder(id);
    if (kind === 'application' && removed) syncApplicationReminder(id);
    if (kind === 'coffee_chat') {
      try {
        if (removed) removeReminder(id);
        else void refreshSavedChats();
      } catch {
        setLoadError('Coffee chat deleted. Restart the app to sync its reminder.');
        setIsDeleting(false);
        void recomputeAndProcessXp(squadId, [], true);
        return;
      }
    }

    // Deleted — leave the modal, then re-check mission progress as best-effort (a delete
    // never awards XP, but it can change a log_count mission's count).
    router.back();
    void recomputeAndProcessXp(squadId, [], true);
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

  if (applicationSuccess) {
    return (
      <StackScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>{applicationSuccess.title}</Text>
        <View style={styles.successCard} accessibilityLiveRegion="polite">
          {applicationSuccess.celebration ? <Text style={styles.reflectionTitle}>{applicationSuccess.celebration}</Text> : null}
          <Text style={styles.body}>
            {applicationSuccess.pending ? 'Checking XP…' : applicationSuccess.xp === undefined
              ? 'XP update unavailable.' : `${applicationSuccess.xp > 0 ? '+' : ''}${applicationSuccess.xp} XP earned`}
          </Text>
          {applicationSuccess.reward?.leveledUp ? (
            <Text style={styles.reflectionTitle}>
              Level {applicationSuccess.reward.newLevel} · {applicationSuccess.reward.newLevelTitle}
            </Text>
          ) : null}
          {applicationSuccess.reward?.badges.map((badge) => (
            <Text key={badge.key} style={styles.label}>{badge.icon} {badge.name}</Text>
          ))}
        </View>
        {applicationFollowUpAt && !applicationFollowUpDone ? <FollowUpStatus allowPrompt /> : null}
        <Button label="Done" onPress={() => router.back()} />
      </StackScrollView>
    );
  }

  if (chatSuccess) {
    const xp = chatSuccess.reward?.xpAwarded ?? chatSuccess.xp;
    return (
      <StackScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>Coffee chat saved</Text>
        <View style={styles.successCard} accessibilityLiveRegion="polite">
          <Text style={styles.reflectionTitle}>
            {xp !== undefined ? `${xp > 0 ? '+' : ''}${xp} XP earned`
              : chatSuccess.pending ? 'Checking XP…' : 'XP update unavailable.'}
          </Text>
          <Text style={styles.label}>
            {chatSuccess.progress ?? (chatSuccess.pending ? 'Checking mission progress…' : 'Mission progress unavailable.')}
          </Text>
          {chatSuccess.reward?.leveledUp ? (
            <Text style={styles.reflectionTitle}>Level {chatSuccess.reward.newLevel} · {chatSuccess.reward.newLevelTitle}</Text>
          ) : null}
          {chatSuccess.reward?.badges.map((badge) => (
            <Text key={badge.key} style={styles.label}>{badge.icon} {badge.name}</Text>
          ))}
        </View>
        {reminderNotice ? <Text accessibilityLiveRegion="polite" style={styles.error}>{reminderNotice}</Text> : null}
        {reminderAt && !coffeeChat.thankYouSent ? <FollowUpStatus allowPrompt /> : null}
        {draftError ? <Text style={styles.error}>{draftError}</Text> : null}
        <Button label="Done" onPress={() => router.back()} />
      </StackScrollView>
    );
  }

  if (kind === 'coffee_chat' && isSaving) {
    return (
      <StackScrollView contentContainerStyle={styles.content}>
        <Text accessibilityLiveRegion="polite" style={styles.title}>Saving coffee chat…</Text>
        <ActivityIndicator color={colors.textMuted} />
      </StackScrollView>
    );
  }

  const chatDate = kind === 'coffee_chat' ? parseLocalDateString(coffeeChat.chatDate) : date;
  const dateControl = showDatePicker ? (
    <DateTimePicker
      value={chatDate}
      maximumDate={kind === 'interview' ? undefined : new Date()}
      mode="date"
      display={Platform.OS === 'ios' ? 'inline' : 'default'}
      themeVariant={scheme}
      onChange={handleDateChange}
      style={styles.datePicker}
    />
  ) : (
    <Button label={formatDate(chatDate)} accessibilityLabel={`Change date. ${formatDate(chatDate)}`} variant="secondary"
      onPress={() => {
        Keyboard.dismiss();
        setShowDatePicker(true);
      }} />
  );

  return (
    <StackScrollView ref={formScroll} contentContainerStyle={styles.content}
      onScroll={kind === 'interview' ? undefined : rememberScrollOffset}
      keyboardDismissMode={kind === 'application' ? 'on-drag' : undefined} scrollEventThrottle={16}>
      <Text style={styles.title}>
        {isEditing ? 'Edit' : 'Add'} {KIND_TITLE[kind]}
      </Text>

      {!isEditing && kind !== 'interview' && squadOptions.length > 1 ? (
        <View style={styles.field}>
          <Text style={styles.label}>Squads</Text>
          <View style={styles.chipRow}>
            {squadOptions.map(({ id: optionId, name }) => (
              <Chip key={optionId} label={name} selected={taggedSquads.includes(optionId)} accentSelected checkbox
                onPress={() => setTaggedSquads((current) => current.includes(optionId)
                  ? current.filter((value) => value !== optionId) : [...current, optionId])} />
            ))}
          </View>
        </View>
      ) : squad?.name ? <Text style={styles.label}>{squad.name}</Text> : null}

      {kind === 'application' ? (
        <>
          <View style={styles.field}>
            <Text style={styles.label}>Status</Text>
            <View style={styles.chipRow}>
              {APPLICATION_STATUSES.map((value) => (
                <Chip key={value} label={capitalize(value)} selected={status === value} accentSelected onPress={() => { Keyboard.dismiss(); setStatus(value); }} />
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
          <TextField ref={companyInput} label="Company (required)" value={company}
            onChangeText={(value) => { setCompany(value); clearFieldError('company'); }}
            error={fieldErrors.company} onFocus={() => keepInputVisible(companyInput.current)}
            returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => roleInput.current?.focus()} />
          <SponsorshipCompanyBadge company={company} squadId={squadId} />
          <TextField ref={roleInput} label="Role (required)" value={role}
            onChangeText={(value) => { setRole(value); clearFieldError('role'); }}
            error={fieldErrors.role} onFocus={() => keepInputVisible(roleInput.current)}
            returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => jobLinkInput.current?.focus()} />
          <View style={styles.field}>
            <TextField ref={jobLinkInput} label="Job link (optional)" value={jobUrl} onChangeText={changeJobUrl}
              placeholder="https://..." autoCapitalize="none" autoCorrect={false} keyboardType="url"
              error={fieldErrors.jobLink} onFocus={() => keepInputVisible(jobLinkInput.current)}
              returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => contactInput.current?.focus()} />
            {jobUrl.trim() && (!company.trim() || !role.trim()) ? (
              <Button label="Fill from link" variant="secondary" onPress={fillFromJobLink} loading={isLookingUpJob} />
            ) : null}
            {savedApplication?.jobLink && jobLink(savedApplication.jobLink).value ? (
              <Button label="Open saved job link" variant="secondary" onPress={() => void openApplicationJobLink()} />
            ) : null}
            {jobLookupMessage ? <Text accessibilityLiveRegion="polite" style={styles.label}>{jobLookupMessage}</Text> : null}
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Source (optional)</Text>
            <View style={styles.chipRow}>
              {Object.entries(applicationSources).map(([key, label]) => (
                <Chip key={key} label={label} selected={source === key} accentSelected onPress={() => {
                  Keyboard.dismiss();
                  setSource(source === key ? null : key as ApplicationSource);
                }} />
              ))}
            </View>
          </View>
          <TextField ref={contactInput} label="Contact (optional)" value={contact} onChangeText={setContact}
            onFocus={() => keepInputVisible(contactInput.current)} returnKeyType="next" submitBehavior="submit"
            onSubmitEditing={() => notesInput.current?.focus()} />
          <TextField ref={notesInput} label="Résumé tailoring note (optional)" value={tailoringNote}
            onChangeText={setTailoringNote} placeholder="What did you change for this role?"
            onFocus={() => keepInputVisible(notesInput.current)} multiline maxLength={300} />
          <View style={styles.field}>
            <Text style={styles.label}>Applied on</Text>
            {dateControl}
            {fieldErrors.appliedOn ? <Text accessibilityLiveRegion="polite" style={styles.error}>{fieldErrors.appliedOn}</Text> : null}
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Deadline (optional)</Text>
            {showDeadlinePicker ? (
              <DateTimePicker value={deadline ? parseLocalDateString(deadline) : new Date()}
                mode="date" display={Platform.OS === 'ios' ? 'inline' : 'default'} themeVariant={scheme}
                onChange={(event, value) => {
                  setShowDeadlinePicker(false);
                  if (event.type !== 'dismissed' && value) setDeadline(toLocalDateString(value));
                }} />
            ) : (
              <Button label={deadline ? formatDate(parseLocalDateString(deadline)) : 'Set deadline'} variant="secondary"
                accessibilityLabel={deadline ? `Change deadline. ${formatDate(parseLocalDateString(deadline))}` : 'Set deadline'}
                onPress={() => { Keyboard.dismiss(); setShowDeadlinePicker(true); }} />
            )}
            {deadline ? <Button label="Clear deadline" variant="secondary" onPress={() => { setDeadline(null); setShowDeadlinePicker(false); }} /> : null}
          </View>
          <FollowUpReminderField kind="application" at={applicationFollowUpAt ?? undefined} done={applicationFollowUpDone}
            onSet={(at) => void changeApplicationReminder(at.toISOString(), false)}
            onRemove={() => void changeApplicationReminder(null, false)}
            onDone={savedApplication ? () => void changeApplicationReminder(applicationFollowUpAt, true) : undefined}
            onRestart={() => void changeApplicationReminder(null, false)} markingDone={isMarkingDone} />
          {reminderNotice ? <Text accessibilityLiveRegion="polite" style={styles.error}>{reminderNotice}</Text> : null}
        </>
      ) : null}

      {kind === 'coffee_chat' ? (
        <>
          {reminder === '1' && savedChat ? (
            <View style={styles.successCard}>
              <Text accessibilityRole="header" style={styles.reflectionTitle}>Follow-up note</Text>
              <Text selectable style={styles.body}>{followUpPrompt(savedChat.personName, savedChat.notes)}</Text>
              <Button label="Copy follow-up draft" variant="secondary"
                onPress={() => void copyFollowUp(followUpPrompt(savedChat.personName, savedChat.notes))} />
              {copyNotice ? <Text accessibilityLiveRegion="polite" style={styles.label}>{copyNotice}</Text> : null}
            </View>
          ) : null}
          <TextField
            ref={nameInput}
            label="Person's name (required)"
            value={coffeeChat.personName}
            onChangeText={(value) => changeCoffeeChat('personName', value)}
            error={fieldErrors.personName}
            onFocus={() => keepInputVisible(nameInput.current)}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => companyInput.current?.focus()}
          />
          <TextField ref={companyInput} label="Company (required)" value={coffeeChat.company}
            onChangeText={(value) => changeCoffeeChat('company', value)} error={fieldErrors.company}
            onFocus={() => keepInputVisible(companyInput.current)} returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => roleInput.current?.focus()} />
          <SponsorshipCompanyBadge company={coffeeChat.company} squadId={squadId} />
          <TextField ref={roleInput} label="Role or title (optional)" value={coffeeChat.role}
            onChangeText={(value) => changeCoffeeChat('role', value)}
            onFocus={() => keepInputVisible(roleInput.current)} returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => notesInput.current?.focus()} />
          <View style={styles.field}>
            <Text style={styles.label}>Chat date</Text>
            {dateControl}
            {showDatePicker && Platform.OS === 'ios' ? (
              <Button label="Done choosing chat date" variant="secondary" onPress={() => setShowDatePicker(false)} />
            ) : null}
            {fieldErrors.chatDate ? <Text accessibilityLiveRegion="polite" style={styles.error}>{fieldErrors.chatDate}</Text> : null}
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>How we met (optional)</Text>
            <View style={styles.chipRow}>
              {Object.entries(coffeeChatOrigins).map(([key, label]) => {
                const origin = key as NonNullable<CoffeeChatFields['howWeMet']>;
                const selected = coffeeChat.howWeMet === origin;
                return <Chip key={origin} label={label} selected={selected} onPress={() => {
                  Keyboard.dismiss();
                  changeCoffeeChat('howWeMet', selected ? null : origin);
                }} />;
              })}
            </View>
          </View>
          <TextField ref={notesInput} label="Something that stuck with you" accessibilityHint="Optional"
            placeholder="e.g. They mentioned how they moved from analytics into strategy"
            value={coffeeChat.notes} onFocus={() => keepInputVisible(notesInput.current)} onChangeText={(value) => changeCoffeeChat('notes', value)} multiline />
          <FollowUpReminderField at={reminderAt} legacyDate={coffeeChat.followUpDate}
            note={savedChat?.notes ?? null} done={Boolean(savedChat?.thankYouSent || coffeeChat.thankYouSent)}
            onSet={setChatReminder} onRemove={clearChatReminder} onClearLegacy={() => changeCoffeeChat('followUpDate', null)}
            onDone={savedChat ? () => void markChatDone() : undefined} markingDone={isMarkingDone} />
          {reminderNotice ? <Text accessibilityLiveRegion="polite" style={styles.error}>{reminderNotice}</Text> : null}
          <AccessiblePressable accessibilityRole="checkbox" accessibilityLabel="Thank-you sent"
            accessibilityState={{ checked: coffeeChat.thankYouSent }} style={styles.checkboxRow} onPress={() => {
              Keyboard.dismiss();
              changeCoffeeChat('thankYouSent', !coffeeChat.thankYouSent);
            }}>
            <Text accessible={false} style={styles.checkboxMark}>{coffeeChat.thankYouSent ? '✓' : ''}</Text>
            <Text style={styles.reflectionTitle}>Thank-you sent</Text>
          </AccessiblePressable>
          {draftError ? <Text accessibilityLiveRegion="polite" style={styles.error}>{draftError}</Text> : null}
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
          <TextField label="Company" value={company} error={fieldErrors.company}
            onChangeText={(value) => { setCompany(value); clearFieldError('company'); }} />
          <TextField label="Role" value={role} error={fieldErrors.role}
            onChangeText={(value) => { setRole(value); clearFieldError('role'); }} />
          <View style={styles.field}>
            <Text style={styles.label}>Date</Text>
            {dateControl}
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Time (optional)</Text>
            {showInterviewTimePicker ? (
              <>
                <DateTimePicker value={localFollowUp(date, interviewTime ?? defaultTime)} mode="time"
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'} themeVariant={scheme}
                  onChange={(event, selected) => {
                    if (Platform.OS !== 'ios') setShowInterviewTimePicker(false);
                    if (event.type !== 'dismissed' && selected) setInterviewTime(followUpTimeOf(selected));
                  }} />
                {Platform.OS === 'ios' ? (
                  <Button label="Set time" variant="secondary" onPress={() => {
                    setInterviewTime(interviewTime ?? defaultTime);
                    setShowInterviewTimePicker(false);
                  }} />
                ) : null}
              </>
            ) : (
              <Button label={interviewTime ? followUpTimeLabel(interviewTime) : 'Choose a time'} variant="secondary"
                onPress={() => { Keyboard.dismiss(); setShowInterviewTimePicker(true); }} />
            )}
            {interviewTime ? <Button label="Clear time" variant="secondary" onPress={() => {
              setInterviewTime(null);
              setShowInterviewTimePicker(false);
            }} /> : null}
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Round type</Text>
            <View style={styles.chipRow}>
              {INTERVIEW_ROUNDS.map((value) => (
                <Chip key={value} label={INTERVIEW_ROUND_LABELS[value]} selected={round === value} onPress={() => {
                  setRound(value);
                  clearFieldError('round');
                }} />
              ))}
            </View>
            {fieldErrors.round ? <Text accessibilityRole="alert" style={styles.error}>{fieldErrors.round}</Text> : null}
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Format (optional)</Text>
            <View style={styles.chipRow}>
              {INTERVIEW_FORMATS.map(({ label, value }) => (
                <Chip key={value} label={label} selected={interviewNotes.format === value}
                  onPress={() => setInterviewNote('format', interviewNotes.format === value ? undefined : value)} />
              ))}
            </View>
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Remind me to prep</Text>
            <View style={styles.chipRow}>
              {INTERVIEW_PREP_CHOICES.map(({ label, value }) => (
                <Chip key={label} label={label} selected={interviewPrep === value} onPress={() => setInterviewPrep(value)} />
              ))}
            </View>
            {!followUpsEnabled ? <Text style={styles.body}>Turn on Follow-up reminders in Settings to get alerts.</Text> : null}
            {interviewPrep && !interviewTime ? <Text style={styles.body}>
              {savedInterview?.prep && savedInterview.reminderAt && savedInterview.interviewDate === toLocalDateString(date)
                && !savedInterview.interviewTime
                ? new Date(savedInterview.reminderAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
                : followUpTimeLabel(defaultTime)} is used when you leave the interview time blank.
            </Text> : null}
            {followUpsEnabled && (interviewPrep || interviewTime) ? <FollowUpStatus allowPrompt /> : null}
          </View>
          <TextField label="Interviewer names and titles (optional)" value={interviewNotes.interviewers ?? ''}
            onChangeText={(value) => setInterviewNote('interviewers', value)} multiline />
          <TextField label="Evidence link (optional)" value={interviewNotes.evidenceLink ?? ''}
            onChangeText={(value) => setInterviewNote('evidenceLink', value)} keyboardType="url" autoCapitalize="none" autoCorrect={false} />
          <View style={styles.field}>
            <Text style={styles.label}>Top 3 questions they asked (optional)</Text>
            {[0, 1, 2].map((index) => (
              <TextField key={index} label={`Question ${index + 1}`} value={interviewNotes.questions?.[index] ?? ''}
                onChangeText={(value) => setInterviewQuestion(index, value)} multiline />
            ))}
          </View>
          {INTERVIEW_REFLECTION_FIELDS.map(([key, label]) => (
            <TextField key={key} label={label} value={interviewNotes[key] ?? ''}
              onChangeText={(value) => setInterviewNote(key, value)} multiline />
          ))}
          <View style={styles.field}>
            <Text style={styles.label}>How confident I felt (optional)</Text>
            <View style={styles.chipRow}>
              {[1, 2, 3, 4, 5].map((value) => (
                <Chip key={value} label={String(value)} selected={interviewNotes.confidence === value}
                  onPress={() => setInterviewNote('confidence', interviewNotes.confidence === value ? undefined : value)} />
              ))}
            </View>
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Thank-you note sent? (optional)</Text>
            <View style={styles.chipRow}>
              <Chip label="Yes" selected={interviewNotes.thankYouSent === true}
                onPress={() => setInterviewNote('thankYouSent', interviewNotes.thankYouSent === true ? undefined : true)} />
              <Chip label="No" selected={interviewNotes.thankYouSent === false}
                onPress={() => setInterviewNote('thankYouSent', interviewNotes.thankYouSent === false ? undefined : false)} />
            </View>
          </View>
          <TextField label="Next steps or expected timeline (optional)" value={interviewNotes.nextSteps ?? ''}
            onChangeText={(value) => setInterviewNote('nextSteps', value)} multiline />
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

      <Button label={kind === 'interview' && !isEditing ? 'Log my interview' : 'Save'} onPress={() => void handleSave()} loading={isSaving} disabledReason={isMarkingDone ? 'Updating the reminder.' : isDeleting ? 'This entry is being deleted.' : null} />
      {isEditing ? (
        <Button label="Delete" variant="secondary" onPress={handleDeletePress} loading={isDeleting} disabledReason={isMarkingDone ? 'Updating the reminder.' : isSaving ? 'This entry is being saved.' : null} />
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
  body: { color: colors.text, fontSize: fontSizes.md },
  reflectionTitle: {
    color: colors.text,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.semibold,
  },
  successCard: {
    gap: spacing.sm,
    padding: spacing.lg,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radii.lg,
  },
  checkboxRow: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    alignItems: 'center',
    gap: spacing.md,
  },
  checkboxMark: {
    width: spacing.xl,
    height: spacing.xl,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.controlBorder,
    color: colors.text,
    backgroundColor: colors.surface,
    textAlign: 'center',
    fontSize: fontSizes.md,
    fontWeight: fontWeights.bold,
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
