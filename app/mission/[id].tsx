// Mission detail (docs/03 #11): title, stage, difficulty stars, XP reward, description,
// tip, and the evidence section — 'link', 'log_count' and 'approval' (docs/08 Step 7) all
// work. No XP is awarded for 'approval' until a squadmate approves it (GameContext).

import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Share, Text, View } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { Card } from '@/components/Card';
import { Button } from '@/components/Button';
import { MockInterviewBriefForm, MockInterviewFeedbackSummary, MockInterviewInvite } from '@/components/MockInterview';
import { StackScrollView } from '@/components/StackScrollView';
import { TextField } from '@/components/TextField';
import { useGame } from '@/context/GameContext';
import { squadInviteMessage } from '@/utils/squadInvite';
import { useSquad } from '@/context/SquadContext';
import { getMissionTemplate, getStage } from '@/game/catalog';
import { validateLink } from '@/game/links';
import type { MockInterviewFeedback } from '@/game/mockInterview';
import { MOCK_INTERVIEW_REQUIRED } from '@/game/interview';
import { getMissionCopy } from '@/game/missionCopy';
import { applicationWorkRemaining, APPLICATION_TAILORING_MISSION, APPLICATION_TAILORING_TARGET, type LogProgress } from '@/game/missionProgress';
import { logMissionUnlockCopy, stageUnlockRequirement } from '@/game/stageUnlocks';
import { eligibleReviewers } from '@/game/reviewer';
import { getMockInterviewReview, sendMockInterviewBrief } from '@/repo/mockInterviewRepo';
import { type UserMission } from '@/repo/missionsRepo';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import { userFacingMessage } from '@/utils/userFacingError';

function difficultyStars(difficulty: number): string {
  return '★'.repeat(difficulty) + '☆'.repeat(3 - difficulty);
}

const LOG_KIND_LABEL: Record<string, string> = {
  application: 'application',
  coffee_chat: 'coffee chat',
  interview: 'interview',
  offer: 'offer',
};

function ApplicationProgressBar({ label, count, target }: { label: string; count: number; target: number }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const reached = count >= target;
  const position = Math.min(count, target);

  return (
    <View accessible accessibilityRole="progressbar"
      accessibilityLabel={reached ? `${label}. Goal met.` : label}
      accessibilityValue={{ min: 0, max: target, now: position }}
      style={styles.progressMetric}>
      <View style={styles.progressHeading}>
        <Text style={styles.progressLabel}>{label}</Text>
        {reached ? <Ionicons name="checkmark-circle" color={colors.success} size={fontSizes.xl} /> : null}
      </View>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, reached && styles.progressFillComplete, { width: `${position / target * 100}%` }]} />
      </View>
    </View>
  );
}

export default function MissionDetailScreen() {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const [expandedTip, setExpandedTip] = useState(false);
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const {
    profile,
    missions,
    stageUnlockCounts,
    aiEnabled,
    isLoading: isMissionsLoading,
    error: missionsError,
    refreshMissions,
    completeLinkMission,
    getLogCountProgress,
    recomputeLogCountMissions,
    processEvent,
    getSavedResumeUrl,
    requestApproval,
  } = useGame();
  const { squad, squads, members, myRequests: requests, isLoading: isSquadLoading, refresh: refreshSquad } = useSquad();
  const squadName = squads.find(({ id: squadId }) => squadId === profile?.squadId)?.name;

  const mission: UserMission | undefined = missions.find((candidate) => candidate.id === id);
  const isApplicationMission = mission?.templateKey === APPLICATION_TAILORING_MISSION;
  const isRealInterview = mission?.templateKey === 'S4_REAL_INTERVIEW';
  const isMockInterview = mission?.templateKey === 'S4_MOCK_INTERVIEW';
  const isResumeFeedback = mission?.templateKey === 'S1_RESUME_FEEDBACK';
  const resumeOwnerId = isResumeFeedback && mission.status === 'available'
    ? profile?.id : undefined;
  const [savedResume, setSavedResume] = useState<{ userId: string; url?: string; error?: string } | null>(null);
  const resume = resumeOwnerId && savedResume?.userId === resumeOwnerId ? savedResume : null;
  const uploadResume = missions.find((candidate) => candidate.templateKey === 'S1_UPLOAD_RESUME');
  const [resumeRead, setResumeRead] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (!resumeOwnerId || !mission) return;
      let current = true;
      setSavedResume(null);
      void getSavedResumeUrl(resumeOwnerId, mission.squadId).then(
        (url) => { if (current) setSavedResume({ userId: resumeOwnerId, url: url ?? undefined }); },
        (err) => {
          if (current) setSavedResume({ userId: resumeOwnerId, error: userFacingMessage(err, 'Could not load the saved résumé link.') });
        },
      );
      return () => { current = false; };
    }, [getSavedResumeUrl, resumeOwnerId, mission?.squadId, resumeRead]),
  );

  const [url, setUrl] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [progress, setProgress] = useState<LogProgress | null>(null);
  const [progressError, setProgressError] = useState<string | null>(null);

  const [approvalUrl, setApprovalUrl] = useState('');
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [isAskingSquad, setIsAskingSquad] = useState(false);
  const [isSharingInvite, setIsSharingInvite] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Refetch missions every time this screen gains focus — returning from the log-entry
  // modal (which can auto-complete this mission) is the main reason to.
  useFocusEffect(
    useCallback(() => {
      refreshMissions();
    }, [refreshMissions]),
  );

  useEffect(() => {
    if (isApplicationMission || isRealInterview) return;
    if (!mission || mission.evidenceType !== 'log_count' || mission.status !== 'available') {
      setProgress(null);
      return;
    }

    let isCurrent = true;
    setProgressError(null);
    getLogCountProgress(mission)
      .then((count) => {
        if (isCurrent) setProgress(count);
      })
      .catch((err) => {
        if (isCurrent) setProgressError(userFacingMessage(err, 'Something went wrong.'));
      });

    return () => {
      isCurrent = false;
    };
  }, [mission, getLogCountProgress, isApplicationMission, isRealInterview]);

  useFocusEffect(useCallback(() => {
    if (!mission || (!isApplicationMission && !isRealInterview) || mission.status === 'locked') return;
    let focused = true;
    setProgressError(null);

    async function loadMissionProgress(currentMission: UserMission) {
      try {
        const current = await getLogCountProgress(currentMission);
        if (!focused) return;
        setProgress(current);
        if (currentMission.status !== 'available' || !current.reachedTarget) return;

        const completed = await recomputeLogCountMissions(currentMission.squadId, currentMission.id);
        if (completed.length > 0) {
          await processEvent(completed.map((earned) => ({ kind: 'mission', mission: earned })), currentMission.squadId);
        }
      } catch (error) {
        if (focused) setProgressError(userFacingMessage(error, isRealInterview ? 'Could not check your interview progress.' : 'Could not check your application progress.'));
      }
    }

    void loadMissionProgress(mission);
    return () => { focused = false; };
  }, [mission, isApplicationMission, isRealInterview, getLogCountProgress, recomputeLogCountMissions, processEvent]));

  async function handleSubmitLink() {
    if (!mission) return;
    setLinkError(null);

    const validation = validateLink(mission.templateKey, url.trim());
    if (!validation.ok) {
      setLinkError(validation.message);
      return;
    }

    setIsSubmitting(true);
    try {
      await completeLinkMission(mission, url.trim());
    } catch (err) {
      setLinkError(userFacingMessage(err, 'Something went wrong. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleAddLogEntry() {
    if (!mission?.logKind) return;
    router.push({ pathname: '/log-entry', params: { kind: mission.logKind, missionId: mission.id } });
  }

  async function handleAskSquad() {
    if (!mission) return;
    setApprovalError(null);

    const trimmed = isResumeFeedback ? '' : approvalUrl.trim();
    if (trimmed) {
      const validation = validateLink(mission.templateKey, trimmed);
      if (!validation.ok) {
        setApprovalError(validation.message);
        return;
      }
    }

    setIsAskingSquad(true);
    try {
      await requestApproval(mission, trimmed || null);
    } catch (err) {
      setApprovalError(userFacingMessage(err, 'Something went wrong. Please try again.'));
    } finally {
      setIsAskingSquad(false);
    }
  }

  async function handleShareInvite() {
    if (!squad || isSharingInvite) return;
    setInviteError(null);
    setIsSharingInvite(true);
    try {
      await Share.share({
        message: squadInviteMessage(squad.inviteCode),
      });
    } catch {
      setInviteError('Could not share the invite. You can copy the code on the Squad tab.');
    } finally {
      setIsSharingInvite(false);
    }
  }

  const latestRequest = requests
    .filter((request) => request.userMissionId === mission?.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const mockFeedbackRequest = isMockInterview && mission.status === 'completed'
    ? latestRequest?.id : undefined;
  const [mockFeedback, setMockFeedback] = useState<{ requestId: string; feedback?: MockInterviewFeedback | null; error?: string }>();
  const [mockFeedbackAttempt, setMockFeedbackAttempt] = useState(0);
  const currentMockFeedback = mockFeedback?.requestId === mockFeedbackRequest ? mockFeedback : undefined;

  useFocusEffect(useCallback(() => {
    if (!mockFeedbackRequest) return;
    let current = true;
    setMockFeedback(undefined);
    void getMockInterviewReview(mockFeedbackRequest).then(
      ({ feedback }) => { if (current) setMockFeedback({ requestId: mockFeedbackRequest, feedback }); },
      (err) => {
        if (current) setMockFeedback({
          requestId: mockFeedbackRequest,
          error: userFacingMessage(err, 'Could not load your interview feedback.'),
        });
      },
    );
    return () => { current = false; };
  }, [mockFeedbackRequest, mockFeedbackAttempt]));

  function memberName(userId: string | undefined): string {
    if (!userId) return 'your squadmate';
    return members.find((member) => member.id === userId)?.displayName?.trim() || 'your squadmate';
  }

  if (isMissionsLoading) {
    return <ActivityIndicator color={colors.textMuted} style={styles.spinner} />;
  }

  if (!mission) {
    return (
      <StackScrollView contentContainerStyle={styles.content}>
        <Text style={styles.error}>{missionsError ?? 'This mission is no longer available.'}</Text>
      </StackScrollView>
    );
  }

  const template = getMissionTemplate(mission.templateKey);
  const description = isApplicationMission
    ? template?.description ?? mission.description
    : mission.description;
  const stage = getStage(mission.stage);
  const isUnlockLogMission = isApplicationMission || mission.templateKey === 'S2_COFFEE_CHATS_3';
  const unlockCopy = isUnlockLogMission && mission.status !== 'locked'
    ? logMissionUnlockCopy(mission.stage, missions, mission.status === 'completed')
    : null;
  const lockedReason = isRealInterview ? MOCK_INTERVIEW_REQUIRED : mission.source === 'base' && mission.stage > 1
    ? stageUnlockRequirement(mission.stage, missions, stageUnlockCounts)
    : 'Locked — finish earlier missions to unlock this one.';
  const { title: displayTitle, tip: displayTip } = getMissionCopy(mission, aiEnabled, profile?.targetRole ?? null);
  const logKindLabel = mission.logKind ? LOG_KIND_LABEL[mission.logKind] : '';
  const applicationComplete = isApplicationMission && mission.status === 'completed';
  const applicationRemaining = isApplicationMission && progress?.tailored != null
    ? applicationWorkRemaining(progress.count, progress.tailored, mission.targetCount)
    : null;

  const reviewers = profile
    ? eligibleReviewers(profile.id, members.map((member) => ({ id: member.id, isBot: member.isBot })))
    : [];
  const hasEligibleReviewer = reviewers.length > 0;

  return (
    <StackScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>{displayTitle}</Text>
      {squadName ? <Text style={styles.meta}>{squadName}</Text> : null}
      {missionsError ? <Text style={styles.error}>{missionsError}</Text> : null}

      <View style={styles.metaRow}>
        {stage ? (
          <Text style={styles.meta}>
            {stage.icon} Stage {stage.id} · {stage.name}
          </Text>
        ) : null}
        <Text style={styles.meta}>{difficultyStars(mission.difficulty)}</Text>
        {template ? <Text style={styles.xp}>+{template.xp} XP</Text> : null}
      </View>

      <Text style={styles.description}>{description}</Text>
      {isApplicationMission ? <Text style={styles.motivation}>Tailored applications tend to get more replies.</Text> : null}
      {unlockCopy ? <Text style={styles.motivation}>{unlockCopy}</Text> : null}

      {mission.source === 'recommended' && mission.reason ? (
        <Text style={styles.reason}>💡 {mission.reason}</Text>
      ) : null}

      {displayTip ? (
        <View style={styles.tipSection}>
          <AccessiblePressable
            style={styles.tipButton}
            accessibilityLabel="Mission tip"
            accessibilityState={{ expanded: expandedTip }}
            onPress={() => setExpandedTip((expanded) => !expanded)}>
            <Ionicons name="information-circle-outline" size={fontSizes.xl} color={colors.info} />
            <Text style={styles.tipLabel}>Mission tip</Text>
          </AccessiblePressable>
          {expandedTip ? <Text style={styles.tip}>{displayTip}</Text> : null}
        </View>
      ) : null}

      <Card>
        {!isMockInterview || mission.status !== 'completed' ? (
          <Text style={styles.sectionLabel}>{isMockInterview ? 'Interview brief' : 'Evidence'}</Text>
        ) : null}

        {isMockInterview ? (
          mission.status === 'locked' ? (
            <Text style={styles.locked}>🔒 {lockedReason}</Text>
          ) : mission.status === 'completed' ? (
            <>
              <Text style={styles.completed}>✅ Mock interview completed</Text>
              {currentMockFeedback?.feedback ? <MockInterviewFeedbackSummary feedback={currentMockFeedback.feedback} /> : null}
              {currentMockFeedback?.error ? (
                <>
                  <Text accessibilityRole="alert" style={styles.error}>{currentMockFeedback.error}</Text>
                  <Button label="Try again" variant="secondary" onPress={() => setMockFeedbackAttempt((attempt) => attempt + 1)} />
                </>
              ) : mockFeedbackRequest && !currentMockFeedback ? <ActivityIndicator color={colors.textMuted} /> : null}
            </>
          ) : mission.status === 'pending_approval' ? (
            <Text style={styles.progress}>Waiting for feedback from {memberName(latestRequest?.reviewerId)}.</Text>
          ) : hasEligibleReviewer ? (
            <MockInterviewBriefForm key={mission.id}
              squadmates={reviewers.map(({ id }) => ({ id, name: memberName(id) }))}
              onSend={async (reviewerId, brief) => {
                await sendMockInterviewBrief(mission.id, reviewerId, brief);
                void Promise.allSettled([refreshMissions(), refreshSquad()]);
              }} />
          ) : isSquadLoading ? (
            <ActivityIndicator color={colors.textMuted} />
          ) : squad?.inviteCode ? (
            <MockInterviewInvite key={squad.id} inviteCode={squad.inviteCode} />
          ) : (
            <Text style={styles.progress}>Open Squad to find your invite link.</Text>
          )
        ) : mission.evidenceType === 'link' ? (
          mission.status === 'completed' ? (
            <Text style={styles.completed}>✅ Completed</Text>
          ) : mission.status === 'locked' ? (
            <Text style={styles.locked}>🔒 {lockedReason}</Text>
          ) : (
            <>
              <TextField
                label="Link"
                value={url}
                onChangeText={setUrl}
                placeholder="https://..."
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                error={linkError}
              />
              <Button label="Submit" onPress={handleSubmitLink} loading={isSubmitting} />
            </>
          )
        ) : isApplicationMission ? (
          mission.status === 'locked' ? (
            <Text style={styles.locked}>🔒 {lockedReason}</Text>
          ) : (
            <>
              {applicationComplete ? (
                <Text accessibilityRole="header" style={styles.completed}>✓ Mission complete</Text>
              ) : null}
              {progressError ? <Text accessibilityLiveRegion="polite" style={styles.error}>{progressError}</Text> : null}
              {progress?.tailored != null ? (
                <>
                  <ApplicationProgressBar label={`${progress.count} of ${mission.targetCount} applications logged`}
                    count={progress.count} target={mission.targetCount} />
                  <ApplicationProgressBar label={`${progress.tailored} of ${APPLICATION_TAILORING_TARGET} résumé tailoring notes`}
                    count={progress.tailored} target={APPLICATION_TAILORING_TARGET} />
                  {!applicationComplete && applicationRemaining ? (
                    <Text style={styles.motivation}>{applicationRemaining}</Text>
                  ) : null}
                  {applicationComplete || progress.count >= mission.targetCount || progress.tailored >= APPLICATION_TAILORING_TARGET ? (
                    <Text style={styles.motivation}>Nice. That’s the hard part done.</Text>
                  ) : null}
                </>
              ) : !progressError ? <ActivityIndicator color={colors.textMuted} /> : null}
              {!applicationComplete ? (
                <>
                  <Button label="Add application" onPress={handleAddLogEntry} />
                  {progress?.tailored != null && progress.count >= mission.targetCount && progress.tailored < APPLICATION_TAILORING_TARGET ? (
                    <Button label="Open Log to add notes" variant="secondary" onPress={() => router.navigate('/log')} />
                  ) : null}
                </>
              ) : null}
            </>
          )
        ) : mission.evidenceType === 'log_count' ? (
          mission.status === 'completed' ? (
            <Text style={styles.completed}>✅ Completed</Text>
          ) : mission.status === 'locked' ? (
            <Text style={styles.locked}>🔒 {lockedReason}</Text>
          ) : (
            <>
              {progressError ? <Text style={styles.error}>{progressError}</Text>
                : isRealInterview ? null : progress === null ? <ActivityIndicator color={colors.textMuted} />
                : <Text style={styles.progress}>{progress.count} of {mission.targetCount} done. {progress.count >= mission.targetCount ? 'Goal reached!' : progress.count >= mission.targetCount * 0.6 ? 'Almost there.' : 'Keep going.'}</Text>}
              <Button label={isRealInterview ? 'Log my interview' : `Add ${logKindLabel}`} onPress={handleAddLogEntry} />
            </>
          )
        ) : mission.evidenceType === 'approval' ? (
          mission.status === 'locked' ? (
            <Text style={styles.locked}>🔒 {lockedReason}</Text>
          ) : mission.status === 'completed' ? (
            <Text style={styles.completed}>
              ✅ Approved by {memberName(latestRequest?.reviewerId)}
              {latestRequest?.comment ? ` · "${latestRequest.comment}"` : ''}
            </Text>
          ) : mission.status === 'pending_approval' ? (
            <Text style={styles.progress}>
              {isResumeFeedback
                ? `Waiting for feedback from ${memberName(latestRequest?.reviewerId)}.`
                : `⏳ Waiting for ${memberName(latestRequest?.reviewerId)} to review.`}
            </Text>
          ) : (
            <>
              {latestRequest?.status === 'rejected' ? (
                <Text style={styles.rejected}>
                  ❌ Rejected by {memberName(latestRequest.reviewerId)}
                  {latestRequest.comment ? ` · "${latestRequest.comment}"` : ''}
                </Text>
              ) : null}
              {isResumeFeedback ? (
                resume?.error ? (
                  <>
                    <Text accessibilityRole="alert" style={styles.error}>{resume.error}</Text>
                    <Button label="Try again" variant="secondary" onPress={() => setResumeRead((read) => read + 1)} />
                  </>
                ) : !resume ? <ActivityIndicator color={colors.textMuted} /> : !resume.url ? (
                  <>
                    <Text style={styles.progress}>Add your résumé first</Text>
                    {uploadResume ? <Button label="Upload your résumé" onPress={() => router.push(`/mission/${uploadResume.id}`)} /> : null}
                  </>
                ) : (
                  <>
                    <Text style={styles.sectionLabel}>Saved résumé link</Text>
                    <Text selectable style={styles.progress}>{resume.url}</Text>
                    {approvalError ? <Text accessibilityRole="alert" style={styles.error}>{approvalError}</Text> : null}
                  </>
                )
              ) : null}
              {isResumeFeedback && !resume?.url ? null : hasEligibleReviewer ? (
                <>
                  {!isResumeFeedback ? <TextField
                    label="Link (optional)"
                    value={approvalUrl}
                    onChangeText={setApprovalUrl}
                    placeholder="https://..."
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    error={approvalError}
                  /> : null}
                  <Button label={isResumeFeedback ? 'Request feedback' : 'Ask squad to confirm'}
                    onPress={handleAskSquad} loading={isAskingSquad} />
                </>
              ) : isSquadLoading ? (
                <ActivityIndicator color={colors.textMuted} />
              ) : squad ? (
                <>
                  <Text style={styles.progress}>Invite a teammate to review this mission with you.</Text>
                  <Button label="Share squad invite" onPress={handleShareInvite} loading={isSharingInvite} />
                  {inviteError ? <Text accessibilityRole="alert" style={styles.error}>{inviteError}</Text> : null}
                </>
              ) : (
                <>
                  <Text style={styles.progress}>Open Squad to check your invite code.</Text>
                  <Button label="Open Squad" variant="secondary" onPress={() => router.navigate('/(tabs)/squad')} />
                </>
              )}
            </>
          )
        ) : null}
      </Card>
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
    fontSize: fontSizes.display,
    fontWeight: fontWeights.bold,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flexWrap: 'wrap',
  },
  meta: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
  xp: {
    color: colors.text,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
  },
  description: {
    color: colors.text,
    fontSize: fontSizes.md,
    lineHeight: fontSizes.xl,
  },
  motivation: {
    color: colors.textMuted,
    fontSize: fontSizes.md,
    lineHeight: fontSizes.xl,
  },
  progressMetric: { gap: spacing.xs },
  progressHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  progressLabel: { color: colors.text, fontSize: fontSizes.md, fontWeight: fontWeights.semibold, flexShrink: 1 },
  progressTrack: {
    height: spacing.sm,
    backgroundColor: colors.surfaceAlt,
    borderColor: colors.controlBorder,
    borderWidth: 1,
    borderRadius: radii.pill,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: colors.progress },
  progressFillComplete: { backgroundColor: colors.success },
  reason: {
    color: colors.text,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
  },
  tipSection: { gap: spacing.sm },
  tipButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
  },
  tipLabel: {
    color: colors.text,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
  },
  tip: { color: colors.textMuted, fontSize: fontSizes.md, lineHeight: fontSizes.xl },
  sectionLabel: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
  },
  completed: {
    color: colors.success,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.semibold,
  },
  locked: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
  progress: {
    color: colors.text,
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.semibold,
  },
  rejected: {
    color: colors.danger,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
  },
  error: {
    color: colors.danger,
    fontSize: fontSizes.md,
    padding: spacing.xl,
  },
}));
