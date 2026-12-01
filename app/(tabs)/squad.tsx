// Squad tab: invite code, weekly raid, members, assigned reviews and live activity.

import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, Share, Text, View } from 'react-native';
import { AccessiblePressable } from '@/components/AccessiblePressable';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Chip } from '@/components/Chip';
import { HeaderBar } from '@/components/HeaderBar';
import { SquadSizeField } from '@/components/SquadSizeField';
import { TextField } from '@/components/TextField';
import { useEncouragements } from '@/context/EncouragementContext';
import { useGame } from '@/context/GameContext';
import { useSquad } from '@/context/SquadContext';
import { ALL_MISSION_TEMPLATES, getMissionTemplate } from '@/game/catalog';
import { CHEER_PRESETS, type EncouragementKind } from '@/game/encouragements';
import { getMissionTitle } from '@/game/missionCopy';
import type { UserMission } from '@/repo/missionsRepo';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import { parseLocalDateString, timeAgo } from '@/utils/dates';
import { squadInviteMessage } from '@/utils/squadInvite';
import { parseSquadSettings } from '@/utils/squadSettings';
import { userFacingMessage } from '@/utils/userFacingError';

export default function SquadScreen() {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const router = useRouter();
  const { profile, aiEnabled, getMissionById } = useGame();
  const {
    squad, members, squadMissions, stats, feed, requests, isLoading, error, refresh, saveSettings,
    leave, archive, removeMember, transferOwnership, changeMission, openMission,
  } = useSquad();
  const {
    unreadCount, refreshLimits, cheerDisabledReason, nudgeDisabledReason, send: sendEncouragement,
  } = useEncouragements();

  const [reviewMissions, setReviewMissions] = useState<Record<string, UserMission>>({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [copyError, setCopyError] = useState(false);
  const [settings, setSettings] = useState<{
    squadId: string;
    initialGoal: number;
    goalInput: string;
    sizeInput: string | null;
  } | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [manageMembersFor, setManageMembersFor] = useState<string | null>(null);
  const [manageMissionsFor, setManageMissionsFor] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const actionDisabledReason = actionBusy ? 'Wait for the current squad action to finish.' : null;
  const [actionError, setActionError] = useState<string | null>(null);
  const fetchedTitleIdsRef = useRef<Set<string>>(new Set());
  const [cheeringFor, setCheeringFor] = useState<string | null>(null);
  const [encourageBusy, setEncourageBusy] = useState(false);
  const [encourageError, setEncourageError] = useState<{ memberId: string; message: string } | null>(null);
  const [sentFlash, setSentFlash] = useState<{ memberId: string; kind: EncouragementKind } | null>(null);

  const myId = profile?.id;
  const isOwner = Boolean(squad && squad.ownerId === myId);
  const managesMembers = isOwner && manageMembersFor === squad?.id;
  const managesMissions = isOwner && manageMissionsFor === squad?.id;
  const leaderboard = [...members].sort((a, b) =>
    (stats?.memberStats[b.id]?.applicationsThisWeek ?? 0) - (stats?.memberStats[a.id]?.applicationsThisWeek ?? 0)
      || (a.displayName ?? '').localeCompare(b.displayName ?? '') || a.id.localeCompare(b.id));
  const pendingReviews = requests
    .filter((request) => request.reviewerId === myId && request.status === 'pending')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  useEffect(() => {
    const toFetch = pendingReviews.filter((request) => !fetchedTitleIdsRef.current.has(request.userMissionId));
    if (toFetch.length === 0) return;
    toFetch.forEach((request) => fetchedTitleIdsRef.current.add(request.userMissionId));

    Promise.all(toFetch.map((request) => getMissionById(request.userMissionId)))
      .then((results) => {
        setReviewMissions((prev) => {
          const next = { ...prev };
          results.forEach((mission, i) => {
            if (mission) next[toFetch[i].userMissionId] = mission;
          });
          return next;
        });
      })
      .catch(() => undefined);
  }, [pendingReviews, getMissionById]);

  const memberIdsKey = members.map((member) => member.id).sort().join(',');
  useEffect(() => {
    if (!squad || members.length === 0) return;
    void refreshLimits(squad.id, members.map((member) => member.id));
    // memberIdsKey (not members itself) keeps this from re-running on every unrelated re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [squad?.id, memberIdsKey]);

  async function runEncourage(receiverId: string, kind: EncouragementKind, message: string | null) {
    if (!squad) return;
    setEncourageBusy(true);
    setEncourageError(null);
    try {
      await sendEncouragement(squad.id, receiverId, kind, message);
      setCheeringFor(null);
      setSentFlash({ memberId: receiverId, kind });
      setTimeout(() => setSentFlash(null), 3000);
    } catch (err) {
      setEncourageError({ memberId: receiverId, message: userFacingMessage(err, 'Could not send that. Try again.') });
    } finally {
      setEncourageBusy(false);
    }
  }

  function requesterName(requesterId: string): string {
    return members.find((member) => member.id === requesterId)?.displayName?.trim() || 'A squadmate';
  }

  function reviewTitle(missionId: string, requesterId: string): string {
    const mission = reviewMissions[missionId];
    const requester = members.find((member) => member.id === requesterId);
    return mission ? getMissionTitle(mission, aiEnabled && requester?.aiEnabled === true) : 'Mission review';
  }

  async function handleRefresh() {
    setIsRefreshing(true);
    try {
      await refresh();
    } finally {
      setIsRefreshing(false);
    }
  }

  function openSettings() {
    if (!squad) return;
    const initialGoal = squad.nextWeeklyGoal?.target ?? squad.weeklyRaidTarget;
    setSettings({
      squadId: squad.id,
      initialGoal,
      goalInput: String(initialGoal),
      sizeInput: squad.maxSize === null ? null : String(squad.maxSize),
    });
    setSettingsError(null);
  }

  async function handleSaveSettings() {
    if (!settings || settings.squadId !== squad?.id) return;
    setSettingsError(null);
    setIsSavingSettings(true);
    try {
      const { weeklyGoal, maxSize } = parseSquadSettings(settings.goalInput, settings.sizeInput);
      await saveSettings(maxSize, weeklyGoal === settings.initialGoal ? null : weeklyGoal);
      setSettings(null);
    } catch (err) {
      setSettingsError(userFacingMessage(err, 'Could not save squad settings. Try again.'));
    } finally {
      setIsSavingSettings(false);
    }
  }

  async function copyInviteCode(code: string) {
    setCopyError(false);
    try {
      if (await Clipboard.setStringAsync(code)) {
        setCopiedCode(code);
      } else {
        setCopyError(true);
      }
    } catch {
      setCopyError(true);
    }
  }

  async function runAction(action: () => Promise<unknown>) {
    setActionError(null);
    setActionBusy(true);
    try {
      await action();
    } catch (err) {
      setActionError(userFacingMessage(err, 'Could not finish that squad action. Try again.'));
    } finally {
      setActionBusy(false);
    }
  }

  function confirmAction(title: string, message: string, label: string, action: () => Promise<unknown>) {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: label, style: 'destructive', onPress: () => void runAction(action) },
    ]);
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <HeaderBar />
      <ScrollView
        contentContainerStyle={styles.content}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} tintColor={colors.textMuted} />
        }>
        <Text accessibilityRole="header" style={styles.title}>Squad</Text>
        <AccessiblePressable accessibilityRole="button" style={styles.row} onPress={() => router.push('/encouragements')}>
          <Text style={styles.rowTitle}>🎉 Encouragements</Text>
          <Text style={styles.rowAction}>{unreadCount > 0 ? `${unreadCount} new` : 'View'}</Text>
        </AccessiblePressable>
        {isLoading ? <ActivityIndicator color={colors.textMuted} /> : null}
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {actionError ? <Text accessibilityRole="alert" style={styles.error}>{actionError}</Text> : null}
        {!squad && !isLoading && !error ? (
          <Card>
            <Text style={styles.empty}>Recruiting feels a little easier with teammates.</Text>
            <Button label="Create or join a squad" onPress={() => router.push('/(setup)/squad-setup')} />
          </Card>
        ) : null}

        {squad && stats ? (
          <>
            <Card>
              <View style={styles.cardHeader}>
                <Text accessibilityRole="header" style={styles.cardTitle}>{squad.name}</Text>
                <Text style={styles.cardSubtitle}>
                  {stats.membersCount} {stats.membersCount === 1 ? 'member' : 'members'}
                  {squad.maxSize === null ? '' : ` · Limit ${squad.maxSize}`}
                </Text>
              </View>
              <AccessiblePressable
                accessibilityRole="button"
                accessibilityLabel={`Copy invite code ${squad.inviteCode}`}
                style={styles.inviteCode}
                onPress={() => void copyInviteCode(squad.inviteCode)}>
                <Text style={styles.cardSubtitle}>Invite code</Text>
                <Text style={styles.code}>{squad.inviteCode}</Text>
                <Text accessibilityLiveRegion="polite" style={styles.rowAction}>
                  {copiedCode === squad.inviteCode ? 'Copied!' : 'Tap to copy'}
                </Text>
              </AccessiblePressable>
              <Button label="Share invite link" variant="secondary" disabledReason={actionDisabledReason}
                onPress={() => void runAction(() => Share.share({ message: squadInviteMessage(squad.inviteCode) }))} />
              {copyError ? <Text accessibilityRole="alert" style={styles.error}>Could not copy the invite code. Try again.</Text> : null}
              {isOwner && settings?.squadId === squad.id ? (
                <>
                  <Text style={styles.cardSubtitle}>Goal changes start next week. Size limit changes apply immediately.</Text>
                  <TextField
                    accessibilityLabel="Weekly goal (applications)"
                    label="Weekly goal (applications)"
                    keyboardType="number-pad"
                    placeholder="e.g. 10 applications"
                    value={settings.goalInput}
                    disabledReason={isSavingSettings ? 'Your squad settings are being saved.' : null}
                    onChangeText={(goalInput) => setSettings({ ...settings, goalInput })}
                  />
                  <SquadSizeField
                    value={settings.sizeInput}
                    onChange={(sizeInput) => setSettings({ ...settings, sizeInput })}
                    disabledReason={isSavingSettings ? 'Your squad settings are being saved.' : null}
                  />
                  {settingsError ? <Text accessibilityRole="alert" style={styles.error}>{settingsError}</Text> : null}
                  <Button label="Save squad settings" loading={isSavingSettings} onPress={handleSaveSettings} />
                  <Button label="Cancel" variant="secondary" disabledReason={isSavingSettings ? 'Your squad settings are being saved.' : null} onPress={() => setSettings(null)} />
                </>
              ) : isOwner ? (
                <Button label="Edit squad settings" variant="secondary" onPress={openSettings} />
              ) : null}
            </Card>

            <Card>
              <Text accessibilityRole="header" style={styles.cardTitle}>Weekly raid</Text>
              <Text style={styles.cardSubtitle}>Squad goal: {squad.weeklyRaidTarget} applications this week</Text>
              {squad.nextWeeklyGoal && squad.nextWeeklyGoal.target !== squad.weeklyRaidTarget ? (
                <Text style={styles.cardSubtitle}>
                  Upcoming goal: {squad.nextWeeklyGoal.target} applications starting{' '}
                  {parseLocalDateString(squad.nextWeeklyGoal.weekStart).toLocaleDateString(undefined, {
                    month: 'short', day: 'numeric',
                  })}
                </Text>
              ) : null}
              {stats.raid && stats.raid.current === 0 ? (
                <Text style={styles.cardSubtitle}>One application this week gets your squad started.</Text>
              ) : stats.raid ? (
                <>
                  <View
                    accessibilityRole="progressbar"
                    accessibilityLabel="Weekly raid progress"
                    accessibilityValue={{ text: `${stats.raid.current} of ${stats.raid.target} applications` }}
                    style={styles.track}>
                    <View style={[styles.fill, stats.raid.reached && styles.fillComplete, { width: `${stats.progressPercent}%` }]} />
                  </View>
                  <View style={styles.cardHeader}>
                    <Text style={styles.cardSubtitle}>{stats.raid.current} of {stats.raid.target} done. {stats.raid.reached ? 'Goal reached!' : stats.progressPercent >= 60 ? 'Almost there.' : 'Keep going.'}</Text>
                    <Text style={styles.cardSubtitle}>{stats.daysLeft} {stats.daysLeft === 1 ? 'day' : 'days'} left</Text>
                  </View>
                </>
              ) : (
                <Text style={styles.cardSubtitle}>{isLoading ? 'Loading weekly progress…' : 'Weekly progress unavailable. Pull down to retry.'}</Text>
              )}
            </Card>

            <Card>
              <Text accessibilityRole="header" style={styles.cardTitle}>Squad missions</Text>
              {squadMissions.length === 0 ? <Text style={styles.cardSubtitle}>No missions assigned yet.</Text> : null}
              {squadMissions.map(({ templateKey, credited, completions }) => (
                <AccessiblePressable key={templateKey} accessibilityRole="button" disabled={actionBusy} accessibilityHint={actionDisabledReason ?? undefined} style={[styles.row, actionBusy && styles.disabledRow]}
                  onPress={() => void runAction(async () => {
                    const id = await openMission(templateKey);
                    router.push(`/mission/${id}`);
                  })}>
                  <View style={styles.missionLabel}>
                    <Text style={styles.rowTitle}>{getMissionTemplate(templateKey)?.title ?? templateKey}</Text>
                    {actionDisabledReason ? <Text style={styles.cardSubtitle}>{actionDisabledReason}</Text> : null}
                  </View>
                  <Text style={styles.cardSubtitle}>{credited ? 'Credited · ' : ''}{completions} completed</Text>
                </AccessiblePressable>
              ))}
              {isOwner ? (
                <Button label={managesMissions ? 'Done' : 'Manage squad missions'} variant="secondary"
                  disabledReason={actionDisabledReason}
                  onPress={() => setManageMissionsFor(managesMissions ? null : squad.id)} />
              ) : null}
              {managesMissions ? ALL_MISSION_TEMPLATES.map((template) => {
                const assigned = squadMissions.some(({ templateKey }) => templateKey === template.key);
                return <Button key={template.key} label={`${assigned ? 'Remove' : 'Assign'} · ${template.title}`}
                  variant="secondary" disabledReason={actionDisabledReason}
                  onPress={() => void runAction(() => changeMission(template.key, !assigned))} />;
              }) : null}
            </Card>

            <View style={styles.cardHeader}>
              <Text accessibilityRole="header" style={styles.sectionLabel}>Leaderboard · This week</Text>
              {isOwner && members.length > 1 ? (
                <Button label={managesMembers ? 'Done' : 'Manage members'} variant="secondary"
                  disabledReason={actionDisabledReason} onPress={() => setManageMembersFor(managesMembers ? null : squad.id)} />
              ) : null}
            </View>
            {leaderboard.map((member, index) => {
              const name = member.displayName?.trim() || 'A squadmate';
              const { applicationsThisWeek, dailyStreak } = stats.memberStats[member.id];
              return (
                <View key={member.id} style={styles.leaderboardEntry}>
                  <View style={styles.memberRow}>
                    <Text style={styles.cardSubtitle}>{index + 1}</Text>
                    <View style={styles.avatar}>
                      <Text style={styles.avatarInitial}>{Array.from(name)[0].toUpperCase()}</Text>
                    </View>
                    <View style={styles.memberDetails}>
                      <Text style={styles.rowTitle}>{name}{squad.ownerId === member.id ? ' · Owner' : ''}</Text>
                      <Text style={styles.cardSubtitle}>
                        Lv {member.level}
                        {applicationsThisWeek === null
                          ? isLoading ? ' · Loading weekly count…' : ' · Weekly count unavailable'
                          : ` · ${applicationsThisWeek} applications this week`}
                      </Text>
                    </View>
                    {dailyStreak > 0 ? (
                      <Text accessibilityLabel={`${dailyStreak}-day streak`} style={styles.cardSubtitle}>🔥 {dailyStreak}</Text>
                    ) : null}
                  </View>
                  {member.id !== myId && !member.isBot ? (
                    <>
                      <View style={styles.encourageRow}>
                        <Button label="👏 Cheer" variant="secondary"
                          disabledReason={encourageBusy ? 'Wait for the current action to finish.' : cheerDisabledReason(member.id)}
                          onPress={() => setCheeringFor(cheeringFor === member.id ? null : member.id)} />
                        <Button label="👋 Nudge" variant="secondary"
                          disabledReason={encourageBusy ? 'Wait for the current action to finish.' : nudgeDisabledReason(member.id)}
                          onPress={() => void runEncourage(member.id, 'nudge', null)} />
                      </View>
                      {cheeringFor === member.id ? (
                        <View style={styles.chipRow}>
                          {CHEER_PRESETS.map((preset) => (
                            <Chip key={preset} label={preset} selected={false}
                              onPress={() => void runEncourage(member.id, 'cheer', preset)} />
                          ))}
                          <Chip label="Just cheer" selected={false} onPress={() => void runEncourage(member.id, 'cheer', null)} />
                        </View>
                      ) : null}
                      {sentFlash?.memberId === member.id ? (
                        <Text accessibilityLiveRegion="polite" style={styles.cardSubtitle}>
                          {sentFlash.kind === 'cheer' ? 'Cheer sent!' : 'Nudge sent!'}
                        </Text>
                      ) : null}
                      {encourageError?.memberId === member.id ? (
                        <Text accessibilityRole="alert" style={styles.error}>{encourageError.message}</Text>
                      ) : null}
                    </>
                  ) : null}
                  {managesMembers && member.id !== myId ? (
                    <>
                      {!member.isBot ? <Button label={`Transfer ownership to ${name}`} variant="secondary"
                        disabledReason={actionDisabledReason} onPress={() => confirmAction('Transfer ownership?',
                          `${name} will manage this squad. You can then leave.`, 'Transfer', () => transferOwnership(member.id))} /> : null}
                      <Button label={`Remove ${name}`} variant="secondary" disabledReason={actionDisabledReason}
                        onPress={() => confirmAction('Remove squad member?',
                          `${name} will lose access to this squad.`, 'Remove', () => removeMember(member.id))} />
                    </>
                  ) : null}
                </View>
              );
            })}
            {isOwner && members.length === 1 ? (
              <Button label="Archive squad" variant="secondary" disabledReason={actionDisabledReason}
                onPress={() => confirmAction('Archive this squad?',
                  'It will leave your switcher and remain available in Archived squads.', 'Archive', archive)} />
            ) : (
              <Button label="Leave squad" variant="secondary" disabledReason={actionDisabledReason}
                onPress={() => {
                  if (isOwner) {
                    setManageMembersFor(squad.id);
                    setActionError('Transfer ownership to a squad member before leaving.');
                    return;
                  }
                  confirmAction('Leave this squad?', 'You will lose access to this squad.', 'Leave', leave);
                }} />
            )}

          </>
        ) : null}

        {pendingReviews.length > 0 ? (
          <>
            <Text accessibilityRole="header" style={styles.sectionLabel}>Pending reviews for you</Text>
            {pendingReviews.map((request) => (
              <AccessiblePressable key={request.id} style={styles.row} onPress={() => router.push(`/review/${request.id}`)}>
                <Text style={styles.rowTitle}>
                  {requesterName(request.requesterId)} · {reviewTitle(request.userMissionId, request.requesterId)}
                </Text>
                <Text style={styles.rowAction}>Review</Text>
              </AccessiblePressable>
            ))}
          </>
        ) : null}

        <Text style={styles.sectionLabel}>Activity</Text>
        {feed.length === 0 && !isLoading && !error ? (
          <Text style={styles.empty}>Your squad’s updates will show up here.</Text>
        ) : (
          feed.map((item) => (
            <View key={item.id} style={styles.feedRow}>
              <Text style={styles.feedMessage}>{item.message}</Text>
              <Text style={styles.feedTime}>{timeAgo(item.createdAt)}</Text>
            </View>
          ))
        )}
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
    gap: spacing.xl,
    padding: spacing.xl,
    paddingBottom: spacing.xxxl,
  },
  title: { color: colors.text, fontSize: fontSizes.display, fontWeight: fontWeights.bold },
  error: {
    color: colors.danger,
    fontSize: fontSizes.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  inviteCode: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radii.md,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  code: {
    color: colors.text,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.bold,
    marginEnd: 'auto',
  },
  encourageRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  track: {
    height: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    backgroundColor: colors.progress,
  },
  fillComplete: {
    backgroundColor: colors.sage,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
  },
  leaderboardEntry: { gap: spacing.xs },
  memberDetails: { flex: 1, gap: spacing.xs },
  avatar: {
    width: spacing.xxl,
    height: spacing.xxl,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceAlt,
  },
  avatarInitial: {
    fontSize: fontSizes.md,
    fontWeight: fontWeights.bold,
    color: colors.text,
  },
  cardTitle: {
    color: colors.text,
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.bold,
  },
  cardSubtitle: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
  sectionLabel: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
    marginTop: spacing.md,
  },
  empty: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
  missionLabel: { flex: 1, gap: spacing.xs },
  disabledRow: { backgroundColor: colors.disabledSurface, borderColor: colors.disabledBorder },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  rowTitle: {
    color: colors.text,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
    flex: 1,
  },
  rowAction: {
    color: colors.text,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.bold,
  },
  feedRow: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  feedMessage: {
    color: colors.text,
    fontSize: fontSizes.sm,
  },
  feedTime: {
    color: colors.textMuted,
    fontSize: fontSizes.xs,
  },
}));
