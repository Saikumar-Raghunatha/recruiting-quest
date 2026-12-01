// Review approval request (docs/03 #13, docs/08 Step 7): mission, requester, Open link,
// the catalog checklist (all ticked to Approve), a required 10+ character comment, and
// Approve/Reject. Only the assigned reviewer can act — anyone else (including the
// requester) sees a read-only view.

import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Text, View } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { Button } from '@/components/Button';
import {
  MockInterviewBriefCard, MockInterviewFeedbackForm, MockInterviewFeedbackSummary, MockInterviewQuestionPlan,
} from '@/components/MockInterview';
import { StackScrollView } from '@/components/StackScrollView';
import { TextField } from '@/components/TextField';
import { useGame } from '@/context/GameContext';
import { useSquad } from '@/context/SquadContext';
import { jobLink } from '@/game/application';
import { APPROVAL_CHECKLISTS } from '@/game/catalog';
import { getMissionTitle } from '@/game/missionCopy';
import { getReviewResumeUrl } from '@/repo/approvalsRepo';
import { getMockInterviewReview, submitMockInterviewFeedback, type MockInterviewReview } from '@/repo/mockInterviewRepo';
import type { UserMission } from '@/repo/missionsRepo';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import { userFacingMessage } from '@/utils/userFacingError';

const MIN_COMMENT_LENGTH = 10;

export default function ReviewRequestScreen() {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const { requestId } = useLocalSearchParams<{ requestId: string }>();
  const router = useRouter();
  const { profile, aiEnabled, getMissionById, processEvent } = useGame();
  const { members, myRequests: requests, respondToRequest, refresh: refreshSquad, isLoading: isSquadLoading, error: squadError } = useSquad();

  const [mission, setMission] = useState<UserMission | null>(null);
  const [isLoadingMission, setIsLoadingMission] = useState(true);
  const [ticked, setTicked] = useState<boolean[]>([]);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<'approve' | 'reject' | null>(null);

  const request = requests.find((candidate) => candidate.id === requestId);
  const mockRequestId = mission?.templateKey === 'S4_MOCK_INTERVIEW' && mission.id === request?.userMissionId
    ? request.id : undefined;
  const [mockReview, setMockReview] = useState<{ requestId: string; review?: MockInterviewReview; error?: string }>();
  const [mockReviewAttempt, setMockReviewAttempt] = useState(0);
  const currentMockReview = mockReview?.requestId === mockRequestId ? mockReview : undefined;

  useFocusEffect(useCallback(() => {
    if (!mockRequestId) return;
    let current = true;
    setMockReview(undefined);
    void getMockInterviewReview(mockRequestId).then(
      (review) => { if (current) setMockReview({ requestId: mockRequestId, review }); },
      (err) => {
        if (current) setMockReview({
          requestId: mockRequestId,
          error: userFacingMessage(err, 'Could not load this interview brief.'),
        });
      },
    );
    return () => { current = false; };
  }, [mockRequestId, mockReviewAttempt, profile?.id, request?.status]));

  const legacyResumeRequester = request && request.status === 'pending' && !request.attachmentUrl
    && request.reviewerId === profile?.id && mission?.id === request.userMissionId
    && mission.templateKey === 'S1_RESUME_FEEDBACK' ? request.requesterId : null;
  const [legacyResume, setLegacyResume] = useState<{ requestId: string; url?: string; error?: string } | null>(null);
  const legacyLink = legacyResumeRequester && legacyResume?.requestId === requestId ? legacyResume : null;

  // Pending requests created before résumé reuse may have an empty attachment.
  useEffect(() => {
    if (!legacyResumeRequester || !requestId || !request) return;
    let current = true;
    void getReviewResumeUrl(requestId, request.squadId).then(
      (url) => { if (current) setLegacyResume({ requestId, url: url ?? undefined }); },
      (err) => {
        if (current) setLegacyResume({ requestId, error: userFacingMessage(err, 'Could not load the saved résumé link.') });
      },
    );
    return () => { current = false; };
  }, [legacyResumeRequester, requestId, request?.squadId]);

  useEffect(() => {
    if (!request) {
      setMission(null);
      setIsLoadingMission(false);
      return;
    }
    let isCurrent = true;
    setError(null);
    setIsLoadingMission(true);
    getMissionById(request.userMissionId, request.squadId)
      .then((result) => {
        if (isCurrent) setMission(result);
      })
      .catch((err) => {
        if (isCurrent) setError(userFacingMessage(err, 'Something went wrong.'));
      })
      .finally(() => {
        if (isCurrent) setIsLoadingMission(false);
      });
    return () => {
      isCurrent = false;
    };
  }, [request?.userMissionId, request?.squadId, getMissionById]);

  const checklist = mission ? APPROVAL_CHECKLISTS[mission.templateKey] ?? [] : [];

  useEffect(() => {
    setTicked(checklist.map(() => false));
  }, [checklist.length, request?.id]);

  function nameFor(userId: string | undefined): string {
    if (!userId) return 'A squadmate';
    return members.find((member) => member.id === userId)?.displayName?.trim() || 'A squadmate';
  }

  function toggleChecklistItem(index: number) {
    setTicked((prev) => prev.map((value, i) => (i === index ? !value : value)));
  }

  const trimmedComment = comment.trim();
  const commentIsLongEnough = trimmedComment.length >= MIN_COMMENT_LENGTH;
  const allTicked = ticked.length === checklist.length && ticked.every(Boolean);
  const canApprove = allTicked && commentIsLongEnough;
  const canReject = commentIsLongEnough;
  const waitingForSave = isSubmitting ? 'Wait while your review is saved.' : null;
  const commentRequired = 'Enter a comment of at least 10 characters.';
  const approveReason = !allTicked && !commentIsLongEnough
    ? 'Complete the checklist and enter a comment of at least 10 characters.'
    : !allTicked ? 'Complete each checklist item.' : !commentIsLongEnough ? commentRequired : null;

  async function handleDecision(decision: 'approved' | 'rejected') {
    if (!request || !mission || !profile || isSubmitting || (decision === 'approved' ? !canApprove : !canReject)) return;
    setError(null);
    setIsSubmitting(decision === 'approved' ? 'approve' : 'reject');
    try {
      await respondToRequest(request.id, decision, trimmedComment, {
        reviewerId: profile.id,
        reviewerName: profile.displayName?.trim() || 'A squadmate',
        requesterName: nameFor(request.requesterId),
        missionTitle: mission.title,
      });
      router.back();
      // The decision has already saved. Reward failures should not invite a second submission.
      void processEvent([{ kind: 'review', requestId: request.id }], request.squadId).catch((error) => {
        if (__DEV__) console.info('[Review] Could not award review XP:', error);
      });
    } catch (err) {
      setError(userFacingMessage(err, 'Something went wrong. Please try again.'));
    } finally {
      setIsSubmitting(null);
    }
  }

  if (isLoadingMission || (!request && isSquadLoading)) {
    return <ActivityIndicator color={colors.textMuted} style={styles.spinner} />;
  }

  if (!request || !mission) {
    return (
      <StackScrollView contentContainerStyle={styles.content}>
        <Text style={styles.error}>{error ?? squadError ?? 'This review request is no longer available.'}</Text>
      </StackScrollView>
    );
  }

  const isReviewer = profile?.id === request.reviewerId;
  const showAi = aiEnabled && (mission.userId === profile?.id
    || members.some((member) => member.id === mission.userId && member.aiEnabled));
  const requesterName = nameFor(request.requesterId);
  const reviewerName = nameFor(request.reviewerId);
  if (mockRequestId) {
    const review = currentMockReview?.review;
    const previousUrl = isReviewer && !review?.brief && request.attachmentUrl?.startsWith('https://')
      ? jobLink(request.attachmentUrl).value : null;
    return (
      <StackScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>{getMissionTitle(mission, showAi)}</Text>
        <Text style={styles.subtitle}>{requesterName} invited {isReviewer ? 'you' : reviewerName} to run a mock interview.</Text>
        {!currentMockReview ? <ActivityIndicator color={colors.textMuted} /> : currentMockReview.error ? (
          <>
            <Text accessibilityRole="alert" style={styles.error}>{currentMockReview.error}</Text>
            <Button label="Try again" variant="secondary" onPress={() => setMockReviewAttempt((attempt) => attempt + 1)} />
          </>
        ) : (
          <>
            {review?.brief ? <MockInterviewBriefCard brief={review.brief} /> : (
              <>
                <Text style={styles.subtitle}>This request was sent before interview briefs were available.</Text>
                {previousUrl ? <Button label="Open attached link" variant="secondary" onPress={() => {
                  setError(null);
                  void Linking.openURL(previousUrl).catch(() => setError('Could not open the link. Ask your squadmate to check it.'));
                }} /> : null}
                {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
              </>
            )}
            {profile?.id === request.requesterId && review?.feedback ? <MockInterviewFeedbackSummary feedback={review.feedback} /> : null}
            {isReviewer && request.status === 'pending' ? (
              <>
                {review?.brief ? (
                  <MockInterviewQuestionPlan key={`questions:${request.id}`} brief={review.brief}
                    storageKey={`mock-interview-questions:${request.reviewerId}:${request.id}`} />
                ) : null}
                <MockInterviewFeedbackForm key={`feedback:${request.id}`} onSubmit={async (feedback) => {
                  await submitMockInterviewFeedback(request.id, feedback);
                  router.back();
                  void refreshSquad().catch(() => undefined);
                  void processEvent([{ kind: 'review', requestId: request.id }], request.squadId).catch((err) => {
                    if (__DEV__) console.info('[Review] Could not award review XP:', err);
                  });
                }} />
              </>
            ) : request.status === 'approved' ? (
              <Text style={styles.resolved}>✅ Feedback submitted</Text>
            ) : request.status === 'pending' ? (
              <Text style={styles.waiting}>Waiting for feedback from {reviewerName}.</Text>
            ) : null}
          </>
        )}
      </StackScrollView>
    );
  }

  const reviewUrl = request.attachmentUrl || legacyLink?.url;

  return (
    <StackScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title}>{getMissionTitle(mission, showAi)}</Text>
      <Text style={styles.subtitle}>
        {requesterName} asks {isReviewer ? 'you' : reviewerName} to confirm
      </Text>

      {reviewUrl ? (
        <Button
          label={mission.templateKey === 'S1_RESUME_FEEDBACK' ? 'Open résumé' : 'Open link'}
          variant="secondary"
          onPress={() => Linking.openURL(reviewUrl).catch(() => {
            setError('Could not open the link. Ask your squadmate to check it.');
          })}
        />
      ) : null}

      {legacyLink?.error ? <Text accessibilityRole="alert" style={styles.error}>{legacyLink.error}</Text> : null}

      {!isReviewer ? (
        request.status === 'pending' ? (
          <Text style={styles.waiting}>Waiting for {reviewerName} to review.</Text>
        ) : (
          <Text style={styles.resolved}>
            {request.status === 'approved' ? '✅ Approved' : '❌ Rejected'} by {reviewerName}
            {request.comment ? ` · "${request.comment}"` : ''}
          </Text>
        )
      ) : request.status !== 'pending' ? (
        <Text style={styles.resolved}>
          You {request.status === 'approved' ? 'approved' : 'rejected'} this
          {request.comment ? ` · "${request.comment}"` : ''}
        </Text>
      ) : (
        <>
          {checklist.length > 0 ? (
            <View style={styles.checklist}>
              <Text style={styles.sectionLabel}>Checklist</Text>
              {checklist.map((item, index) => (
                <AccessiblePressable
                  key={item}
                  onPress={() => toggleChecklistItem(index)}
                  accessibilityRole="checkbox"
                  accessibilityLabel={item}
                  accessibilityState={{ checked: Boolean(ticked[index]) }}>
                  <Text style={styles.checklistItem}>{ticked[index] ? '☑' : '☐'} {item}</Text>
                </AccessiblePressable>
              ))}
            </View>
          ) : null}

          <TextField
            label="Comment (required, 10+ characters)"
            value={comment}
            onChangeText={setComment}
            placeholder="What did you see or discuss?"
            multiline
            numberOfLines={3}
            error={comment.length > 0 && !commentIsLongEnough ? 'Comment must be at least 10 characters.' : null}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <View style={styles.actionsRow}>
            <View style={styles.actionButton}>
              <Button
                label="Reject ✕"
                variant="secondary"
                onPress={() => handleDecision('rejected')}
                disabledReason={waitingForSave ?? (!canReject ? commentRequired : null)}
                loading={isSubmitting === 'reject'}
              />
            </View>
            <View style={styles.actionButton}>
              <Button
                label="Approve ✅"
                onPress={() => handleDecision('approved')}
                disabledReason={waitingForSave ?? approveReason}
                loading={isSubmitting === 'approve'}
              />
            </View>
          </View>
        </>
      )}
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
    fontSize: fontSizes.md,
    fontWeight: fontWeights.semibold,
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
  waiting: {
    color: colors.warning,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.semibold,
  },
  resolved: {
    color: colors.text,
    fontSize: fontSizes.md,
  },
  checklist: {
    gap: spacing.sm,
  },
  sectionLabel: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
  },
  checklistItem: {
    color: colors.text,
    fontSize: fontSizes.md,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  actionButton: {
    flex: 1,
  },
  error: {
    color: colors.danger,
    fontSize: fontSizes.sm,
  },
}));
