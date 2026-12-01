// Review approval request (docs/03 #13, docs/08 Step 7): mission, requester, Open link,
// the catalog checklist (all ticked to Approve), a required 10+ character comment, and
// Approve/Reject. Only the assigned reviewer can act — anyone else (including the
// requester) sees a read-only view.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Text, View } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { Button } from '@/components/Button';
import { StackScrollView } from '@/components/StackScrollView';
import { TextField } from '@/components/TextField';
import { useGame } from '@/context/GameContext';
import { useSquad } from '@/context/SquadContext';
import { APPROVAL_CHECKLISTS } from '@/game/catalog';
import { getMissionTitle } from '@/game/missionCopy';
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
  const { profile, aiEnabled, getMissionById, getSavedLinkedInUrl, processEvent } = useGame();
  const { members, myRequests: requests, respondToRequest, isLoading: isSquadLoading, error: squadError } = useSquad();

  const [mission, setMission] = useState<UserMission | null>(null);
  const [isLoadingMission, setIsLoadingMission] = useState(true);
  const [ticked, setTicked] = useState<boolean[]>([]);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<'approve' | 'reject' | null>(null);

  const request = requests.find((candidate) => candidate.id === requestId);
  const isReviewer = request !== undefined && profile?.id === request.reviewerId;
  const linkedInRequester = isReviewer && request.status === 'pending' ? request.requesterId : null;
  const [linkedIn, setLinkedIn] = useState<{ requestId: string; url?: string; error?: string } | null>(null);
  const currentLinkedIn = linkedInRequester && linkedIn?.requestId === requestId ? linkedIn : null;

  useEffect(() => {
    if (!linkedInRequester || !requestId) return;
    let current = true;
    void getSavedLinkedInUrl(linkedInRequester).then(
      (url) => { if (current) setLinkedIn({ requestId, url: url ?? undefined }); },
      (err) => {
        if (current) setLinkedIn({ requestId, error: userFacingMessage(err, 'Could not load the saved LinkedIn link.') });
      },
    );
    return () => { current = false; };
  }, [getSavedLinkedInUrl, linkedInRequester, requestId]);

  useEffect(() => {
    if (!request) {
      setMission(null);
      setIsLoadingMission(false);
      return;
    }
    let isCurrent = true;
    setError(null);
    setIsLoadingMission(true);
    getMissionById(request.userMissionId)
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
  }, [request?.userMissionId, getMissionById]);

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
      void processEvent([{ kind: 'review', requestId: request.id }]).catch((error) => {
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

  const showAi = aiEnabled && (mission.userId === profile?.id
    || members.some((member) => member.id === mission.userId && member.aiEnabled));
  const requesterName = nameFor(request.requesterId);
  const reviewerName = nameFor(request.reviewerId);

  const linkedInUrl = currentLinkedIn?.url;
  const attachmentUrl = request.attachmentUrl;
  const reviewLinks = [
    ...(attachmentUrl && attachmentUrl.trim() !== linkedInUrl ? [{ label: 'Open link', url: attachmentUrl }] : []),
    ...(linkedInUrl ? [{ label: 'Open LinkedIn profile', url: linkedInUrl }] : []),
  ];

  return (
    <StackScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title}>{getMissionTitle(mission, showAi)}</Text>
      <Text style={styles.subtitle}>
        {requesterName} asks {isReviewer ? 'you' : reviewerName} to confirm
      </Text>

      {reviewLinks.map(({ label, url }) => (
        <Button key={label} label={label} variant="secondary" onPress={() => {
          void Linking.openURL(url).catch(() => setError('Could not open the link. Ask your squadmate to check it.'));
        }} />
      ))}
      {currentLinkedIn?.error ? <Text style={styles.error}>{currentLinkedIn.error}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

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
