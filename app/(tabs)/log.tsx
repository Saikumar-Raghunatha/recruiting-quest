// Log tab (docs/03 #7): a segmented control (Applications | Coffee chats | Interviews),
// newest-first lists with a status chip on applications, empty states, and a floating +
// button that opens the Add log entry modal for whichever segment is showing.

import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Linking, ScrollView, Text, View } from 'react-native';
import { AccessiblePressable } from '@/components/AccessiblePressable';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card } from '@/components/Card';
import { Button } from '@/components/Button';
import { DuplicateLogReview, type DuplicateReviewGroup } from '@/components/DuplicateLogReview';
import { FollowUpStatus } from '@/components/FollowUpStatus';
import { HeaderBar } from '@/components/HeaderBar';
import { useAuth } from '@/context/AuthContext';
import { useFollowUps } from '@/context/FollowUpContext';
import { INTERVIEW_ROUND_LABELS } from '@/game/interview';
import { useGame } from '@/context/GameContext';
import { duplicateGroups, logDuplicateKey } from '@/game/logDuplicates';
import { jobLink } from '@/game/application';
import { followUpLabel } from '@/game/followUp';
import {
  deleteApplication,
  deleteCoffeeChat,
  mergeLogEntries,
  listMyApplications,
  listMyCoffeeChats,
  listMyInterviews,
  type Application,
  type ApplicationStatus,
  type CoffeeChat,
  type Interview,
  type InterviewOutcome,
  type LogEntryKind,
} from '@/repo/logsRepo';
import { fontSizes, fontWeights, radii, spacing, type ThemeColors } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import { parseLocalDateString } from '@/utils/dates';
import { userFacingMessage } from '@/utils/userFacingError';

const SEGMENTS: { key: LogEntryKind; label: string }[] = [
  { key: 'application', label: 'Applications' },
  { key: 'coffee_chat', label: 'Coffee chats' },
  { key: 'interview', label: 'Interviews' },
];

const APPLICATION_STATUS_COLOR: Record<ApplicationStatus, keyof ThemeColors> = {
  applied: 'textMuted',
  responded: 'info',
  interviewing: 'info',
  offer: 'success',
  rejected: 'danger',
};

const APPLICATION_STATUS_LABEL: Record<ApplicationStatus, string> = {
  applied: 'Applied',
  responded: 'Responded',
  interviewing: 'Interviewing',
  offer: 'Offer',
  rejected: 'Rejected',
};

const INTERVIEW_OUTCOME_COLOR: Record<InterviewOutcome, keyof ThemeColors> = {
  pending: 'textMuted',
  passed: 'success',
  failed: 'danger',
};

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatDate(dateString: string): string {
  return parseLocalDateString(dateString).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function LogScreen() {
  const { profile } = useGame();
  return <MembershipLog key={`${profile?.id}:${profile?.squadId}`} squadId={profile?.squadId ?? null} />;
}

function MembershipLog({ squadId }: { squadId: string | null }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const { session } = useAuth();
  const router = useRouter();
  const { focusFollowUps } = useLocalSearchParams<{ focusFollowUps?: string }>();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const lastFollowUpLink = useRef<string | undefined>(undefined);
  const { reminders, mergeLogReminders, removeReminder, syncApplicationReminder, refreshSavedChats } = useFollowUps();
  const { refresh } = useGame();
  const [reviewingDuplicates, setReviewingDuplicates] = useState(false);

  const [segment, setSegment] = useState<LogEntryKind>('application');
  const [applications, setApplications] = useState<Application[] | null>(null);
  const [coffeeChats, setCoffeeChats] = useState<CoffeeChat[] | null>(null);
  const [interviews, setInterviews] = useState<Interview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const followUps = [...reminders].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  useEffect(() => {
    if (reminders.length === 0) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [reminders.length]);

  useFocusEffect(useCallback(() => {
    if (focusFollowUps && focusFollowUps !== lastFollowUpLink.current) {
      lastFollowUpLink.current = focusFollowUps;
      scroll.current?.scrollTo({ y: 0, animated: false });
    }
  }, [focusFollowUps]));

  // Refetch on focus and ignore responses after the tab closes or the account changes.
  useFocusEffect(useCallback(() => {
    if (!session || !squadId) return;
    let current = true;
    setError(null);
    void Promise.all([
      listMyApplications(session.user.id, squadId),
      listMyCoffeeChats(session.user.id, squadId),
      listMyInterviews(session.user.id, squadId),
    ])
      .then(([apps, chats, interviewRows]) => {
        if (!current) return;
        setApplications(apps);
        setCoffeeChats(chats);
        setInterviews(interviewRows);
      })
      .catch((err) => {
        if (current) setError(userFacingMessage(err, 'Could not load your log. Open the Log tab again to retry.'));
      });
    return () => { current = false; };
  }, [session?.user.id, squadId]));

  function openEntry(kind: LogEntryKind, id?: string) {
    router.push({ pathname: '/log-entry', params: id ? { kind, id } : { kind } });
  }

  async function openJobLink(url: string) {
    try {
      await Linking.openURL(url);
    } catch {
      setError('Could not open this job link.');
    }
  }

  const reviewGroups: DuplicateReviewGroup[] = [
    ...duplicateGroups(applications ?? [], logDuplicateKey).map((rows) => ({
      id: rows[0].id, kind: 'application' as const, title: `${rows[0].role} · ${rows[0].company}`,
      entries: rows.map((row) => ({
        id: row.id, date: formatDate(row.appliedOn), detail: row.tailoringNote ?? row.contact ?? '',
        fields: [row.jobLink, row.tailoringNote, row.source, row.contact, row.deadline, row.followUpAt, row.status !== 'applied'],
      })),
    })),
    ...duplicateGroups(coffeeChats ?? [], logDuplicateKey).map((rows) => ({
      id: rows[0].id, kind: 'coffee_chat' as const, title: `${rows[0].personName} · ${rows[0].company}`,
      entries: rows.map((row) => ({
        id: row.id, date: formatDate(row.chatDate), detail: row.notes ?? row.role ?? '',
        fields: [row.role, row.howWeMet, row.notes, row.followUpDate,
          row.thankYouSent, reminders.some(({ chatId }) => chatId === row.id)],
      })),
    })),
  ];

  async function deleteDuplicate(kind: DuplicateReviewGroup['kind'], id: string) {
    if (!squadId) return;
    if (kind === 'application') {
      if (await deleteApplication(id, squadId)) syncApplicationReminder(id);
      setApplications((rows) => rows?.filter((row) => row.id !== id) ?? null);
    } else {
      const removed = await deleteCoffeeChat(id, squadId);
      setCoffeeChats((rows) => rows?.filter((row) => row.id !== id) ?? null);
      try {
        if (removed) removeReminder(id);
        else void refreshSavedChats();
      } catch { setError('Entry deleted. Reopen the app to sync its reminder.'); }
    }
    void refresh();
  }

  async function mergeDuplicates(kind: DuplicateReviewGroup['kind'], keeper: string, removed: string[]) {
    if (!squadId) return;
    const ids = new Set([keeper, ...removed]);
    const before = kind === 'coffee_chat' ? reminders.filter((row) => ids.has(row.chatId)) : [];
    const result = await mergeLogEntries(kind, keeper, removed, before.length > 0, squadId);
    if (result.kind === 'application') {
      setApplications((rows) => rows?.filter((row) => !removed.includes(row.id))
        .map((row) => row.id === keeper ? result.entry : row) ?? null);
    } else {
      setCoffeeChats((rows) => rows?.filter((row) => !removed.includes(row.id))
        .map((row) => row.id === keeper ? result.entry : row) ?? null);
    }
    mergeLogReminders(result.entry, removed, before);
    void refresh();
  }

  const isLoading = applications === null || coffeeChats === null || interviews === null;
  const showApplicationStart = segment === 'application' && applications?.length === 0 && !error;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <HeaderBar />
      <Text accessibilityRole="header" style={styles.title}>Log</Text>
      <View style={styles.segmentedControl}>
        {SEGMENTS.map((item) => (
          <AccessiblePressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: segment === item.key }}
            onPress={() => setSegment(item.key)}
            style={[styles.segment, segment === item.key && styles.segmentActive]}>
            <Text style={[styles.segmentLabel, segment === item.key && styles.segmentLabelActive]}>
              {item.label}
            </Text>
          </AccessiblePressable>
        ))}
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <ScrollView ref={scroll} contentContainerStyle={styles.list}>
        {followUps.length > 0 ? (
          <View style={styles.followUps}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Follow-ups due</Text>
            {followUps.map((item) => {
              const overdue = Date.parse(item.at) <= now;
              return (
                <AccessiblePressable key={item.chatId} style={[styles.row, overdue && styles.overdueRow]}
                  accessibilityHint="Opens the saved chat and follow-up draft"
                  onPress={() => router.push({ pathname: '/log-entry',
                    params: { kind: 'coffee_chat', id: item.chatId, reminder: '1' } })}>
                  <View style={styles.rowMain}>
                    <Text style={styles.rowTitle}>{item.name} · {item.company}</Text>
                    <Text style={overdue ? styles.overdue : styles.rowSubtitle}>
                      {overdue ? 'Overdue · ' : 'Upcoming · '}{followUpLabel(item.at)}
                    </Text>
                    {item.note?.trim() ? <Text style={styles.rowSubtitle}>{item.note}</Text> : null}
                  </View>
                </AccessiblePressable>
              );
            })}
            <FollowUpStatus allowPrompt />
          </View>
        ) : null}
        {isLoading && !error ? <ActivityIndicator color={colors.textMuted} /> : null}
        {reviewGroups.length > 0 ? (
          <Button label="Review duplicate entries" variant="secondary" onPress={() => setReviewingDuplicates(true)} />
        ) : null}

        {segment === 'application' && applications ? (
          showApplicationStart ? (
            <Card>
              <Text style={styles.empty}>Your next step starts with one application.</Text>
              <Button label="Log an application" onPress={() => openEntry('application')} />
            </Card>
          ) : (
            applications.map((application) => {
              const link = application.jobLink && jobLink(application.jobLink).value;
              return (
                <View key={application.id} style={styles.applicationCard}>
                  <AccessiblePressable style={styles.applicationEntry}
                    accessibilityHint="Opens this application for editing"
                    onPress={() => openEntry('application', application.id)}>
                    <View style={styles.rowMain}>
                      <Text style={styles.rowTitle}>{application.company}</Text>
                      <Text style={styles.rowSubtitle}>
                        {application.role} · {formatDate(application.appliedOn)}
                      </Text>
                      {application.followUpDone ? (
                        <Text style={styles.rowSubtitle}>Follow-up done</Text>
                      ) : application.followUpAt ? (
                        <Text style={styles.rowSubtitle}>Follow-up · {followUpLabel(application.followUpAt)}</Text>
                      ) : null}
                    </View>
                    <View style={styles.chip}>
                      <Text style={[styles.chipLabel, { color: colors[APPLICATION_STATUS_COLOR[application.status]] }]}>
                        {APPLICATION_STATUS_LABEL[application.status]}
                      </Text>
                    </View>
                  </AccessiblePressable>
                  {link ? (
                    <AccessiblePressable style={styles.applicationLink} accessibilityRole="link"
                      accessibilityLabel={`Open job link for ${application.role} at ${application.company}`}
                      onPress={() => void openJobLink(link)}>
                      <Text style={styles.applicationLinkText}>Open job link</Text>
                    </AccessiblePressable>
                  ) : null}
                </View>
              );
            })
          )
        ) : null}

        {segment === 'coffee_chat' && coffeeChats ? (
          coffeeChats.length === 0 ? (
            <Card><Text style={styles.empty}>Add a coffee chat to remember who you met.</Text></Card>
          ) : (
            coffeeChats.map((chat) => (
              <AccessiblePressable key={chat.id} style={styles.row} accessibilityHint="Opens this coffee chat for editing" onPress={() => openEntry('coffee_chat', chat.id)}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle}>{chat.personName}</Text>
                  <Text style={styles.rowSubtitle}>
                    {chat.company} · {formatDate(chat.chatDate)}
                  </Text>
                  {chat.notes?.trim() ? <Text style={styles.rowSubtitle}>{chat.notes}</Text> : null}
                </View>
              </AccessiblePressable>
            ))
          )
        ) : null}

        {segment === 'interview' && interviews ? (
          interviews.length === 0 ? (
            <Card><Text style={styles.empty}>Your interviews will show up here as you log them.</Text></Card>
          ) : (
            interviews.map((interview) => (
              <AccessiblePressable key={interview.id} style={styles.row} accessibilityHint="Opens this interview for editing" onPress={() => openEntry('interview', interview.id)}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle}>{[interview.company, interview.role].filter(Boolean).join(' · ')}</Text>
                  <Text style={styles.rowSubtitle}>
                    {INTERVIEW_ROUND_LABELS[interview.round]} · {formatDate(interview.interviewDate)}
                  </Text>
                </View>
                <View style={styles.chip}>
                  <Text style={[styles.chipLabel, { color: colors[INTERVIEW_OUTCOME_COLOR[interview.outcome]] }]}>{capitalize(interview.outcome)}</Text>
                </View>
              </AccessiblePressable>
            ))
          )
        ) : null}
      </ScrollView>

      {reviewingDuplicates ? (
        <DuplicateLogReview groups={reviewGroups} onClose={() => setReviewingDuplicates(false)}
          onDelete={deleteDuplicate} onMerge={mergeDuplicates} />
      ) : null}

      {!showApplicationStart ? (
        <AccessiblePressable
          style={styles.fab}
          onPress={() => openEntry(segment)}
          accessibilityRole="button"
          accessibilityLabel={segment === 'application' ? 'Add application' : segment === 'coffee_chat' ? 'Add coffee chat' : 'Add interview'}>
          <Ionicons name="add" size={fontSizes.xxl} color={colors.textOnAccent} />
        </AccessiblePressable>
      ) : null}
    </SafeAreaView>
  );
}

const useStyles = createThemedStyles((colors) => ({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  title: {
    marginHorizontal: spacing.xl,
    marginTop: spacing.lg,
    color: colors.text,
    fontSize: fontSizes.display,
    fontWeight: fontWeights.bold,
  },
  segmentedControl: {
    flexDirection: 'row',
    margin: spacing.lg,
    marginHorizontal: spacing.xl,
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xs,
    gap: spacing.xs,
  },
  segment: {
    flex: 1,
    paddingVertical: spacing.sm,
    borderRadius: radii.lg,
    alignItems: 'center',
  },
  segmentActive: {
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.controlBorder,
  },
  segmentLabel: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
  },
  segmentLabelActive: {
    color: colors.text,
  },
  list: {
    gap: spacing.lg,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxxl * 2,
  },
  followUps: { gap: spacing.sm },
  sectionTitle: { color: colors.text, fontSize: fontSizes.lg, fontWeight: fontWeights.bold },
  overdueRow: { borderColor: colors.danger },
  overdue: { color: colors.danger, fontSize: fontSizes.sm, fontWeight: fontWeights.semibold },
  applicationCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
  },
  applicationEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radii.xl,
  },
  applicationLink: {
    alignItems: 'flex-start',
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    borderBottomLeftRadius: radii.xl,
    borderBottomRightRadius: radii.xl,
  },
  applicationLinkText: {
    color: colors.text,
    fontSize: fontSizes.sm,
    textDecorationLine: 'underline',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.lg,
  },
  rowMain: {
    flex: 1,
    gap: spacing.xs,
  },
  rowTitle: {
    color: colors.text,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.semibold,
  },
  rowSubtitle: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
  chip: {
    backgroundColor: colors.background,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
  },
  chipLabel: {
    fontSize: fontSizes.xs,
    fontWeight: fontWeights.semibold,
  },
  empty: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
  error: {
    color: colors.danger,
    fontSize: fontSizes.sm,
    paddingHorizontal: spacing.lg,
  },
  fab: {
    position: 'absolute',
    right: spacing.xl,
    bottom: spacing.xl,
    width: spacing.xxxl + spacing.sm,
    height: spacing.xxxl + spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.accentButton,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
