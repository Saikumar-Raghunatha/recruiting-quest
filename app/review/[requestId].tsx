// Review approval request (docs/03 #13, docs/08 Step 7): mission, requester, Open link,
// the catalog checklist (all ticked to Approve), a required 10+ character comment, and
// Approve/Reject. Only the assigned reviewer can act — anyone else (including the
// requester) sees a read-only view.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { TextField } from '@/components/TextField';
import { useGame } from '@/context/GameContext';
import { useSquad } from '@/context/SquadContext';
import { APPROVAL_CHECKLISTS } from '@/game/catalog';
import { getMissionTitle } from '@/game/missionCopy';
import type { UserMission } from '@/repo/missionsRepo';
import { colors, fontSizes, fontWeights, radii, spacing } from '@/theme';
import { userFacingMessage } from '@/utils/userFacingError';

const MIN_COMMENT_LENGTH = 10;

export default function ReviewRequestScreen() {
  const { requestId } = useLocalSearchParams<{ requestId: string }>();
  const router = useRouter();
  const { profile, aiEnabled, getMissionById, processEvent } = useGame();
  const { members, requests, respondToRequest, isLoading: isSquadLoading, error: squadError } = useSquad();

  const [mission, setMission] = useState<UserMission | null>(null);
  const [isLoadingMission, setIsLoadingMission] = useState(true);
  const [ticked, setTicked] = useState<boolean[]>([]);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<'approve' | 'reject' | null>(null);

  const request = requests.find((candidate) => candidate.id === requestId);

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
    return (
      <SafeAreaView style={styles.safeArea}>
        <ActivityIndicator color={colors.accent} style={styles.spinner} />
      </SafeAreaView>
    );
  }

  if (!request || !mission) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Text style={styles.error}>{error ?? squadError ?? 'This review request is no longer available.'}</Text>
      </SafeAreaView>
    );
  }

  const isReviewer = profile?.id === request.reviewerId;
  const showAi = aiEnabled && (mission.userId === profile?.id
    || members.some((member) => member.id === mission.userId && member.aiEnabled));
  const requesterName = nameFor(request.requesterId);
  const reviewerName = nameFor(request.reviewerId);

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.content}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>{getMissionTitle(mission, showAi)}</Text>
        <Text style={styles.subtitle}>
          {requesterName} asks {isReviewer ? 'you' : reviewerName} to confirm
        </Text>

        {request.attachmentUrl ? (
          <Button
            label="Open link"
            variant="secondary"
            onPress={() => Linking.openURL(request.attachmentUrl!).catch(() => {
              setError('Could not open the link. Ask your squadmate to check it.');
            })}
          />
        ) : null}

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
                  <Text
                    key={item}
                    style={styles.checklistItem}
                    onPress={() => toggleChecklistItem(index)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: ticked[index] }}>
                    {ticked[index] ? '☑' : '☐'} {item}
                  </Text>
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
                  disabled={!canReject || isSubmitting !== null}
                  loading={isSubmitting === 'reject'}
                />
              </View>
              <View style={styles.actionButton}>
                <Button
                  label="Approve ✅"
                  onPress={() => handleDecision('approved')}
                  disabled={!canApprove || isSubmitting !== null}
                  loading={isSubmitting === 'approve'}
                />
              </View>
            </View>
          </>
        )}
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
  // Normal text, not a big heading — the native "Review request" header (app/_layout.tsx)
  // already titles this screen; an xxl/bold title here used to render oversized and
  // blurred right behind it, overlapping the header.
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
});
