// Squad tab: invite code, weekly raid, members, assigned reviews and live activity.

import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, RefreshControl, ScrollView, Share, Text, View } from 'react-native';
import { AccessiblePressable } from '@/components/AccessiblePressable';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AccessibleSwitch } from '@/components/AccessibleSwitch';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Chip } from '@/components/Chip';
import { HeaderBar } from '@/components/HeaderBar';
import { RequestNudgeButton, RequestNudgeInbox } from '@/components/RequestNudges';
import { SquadSizeField } from '@/components/SquadSizeField';
import { TextField } from '@/components/TextField';
import { useEncouragements } from '@/context/EncouragementContext';
import { useRequestNudges } from '@/context/RequestNudgeContext';
import { useGame } from '@/context/GameContext';
import { useLeads } from '@/context/LeadsContext';
import { useSquad } from '@/context/SquadContext';
import { ALL_MISSION_TEMPLATES, getMissionTemplate } from '@/game/catalog';
import { CHEER_PRESETS, type EncouragementKind } from '@/game/encouragements';
import { isLeadVisibleByAge, validateLeadInput } from '@/game/leads';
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
    squad, members, squadMissions, stats, feed, requests, myRequests, isLoading, error, refresh, saveSettings,
    leave, archive, removeMember, transferOwnership, changeMission, openMission,
  } = useSquad();
  const {
    unreadCount, refreshLimits, cheerDisabledReason, nudgeDisabledReason, send: sendEncouragement,
  } = useEncouragements();
  const {
    leads, isLoading: leadsLoading, error: leadsError, refresh: refreshLeads,
    share: shareLead, remove: removeLead, toggleInterest, markReferral,
  } = useLeads();

  const { states: nudgeStates, notices, ready: nudgesReady, error: nudgeError, refreshNudges, sendNudge, seeNudge } = useRequestNudges();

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
  const [isSharingLead, setIsSharingLead] = useState(false);
  const [leadForm, setLeadForm] = useState({ company: '', role: '', jobUrl: '', note: '', canRefer: false });
  const [leadFormError, setLeadFormError] = useState<string | null>(null);
  const [isSavingLead, setIsSavingLead] = useState(false);
  const [leadBusyId, setLeadBusyId] = useState<string | null>(null);
  const [leadActionError, setLeadActionError] = useState<{ leadId: string; message: string } | null>(null);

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

  const pendingSent = myRequests
    .filter((request) => request.squadId === squad?.id && request.requesterId === myId && request.status === 'pending')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  useEffect(() => {
    const toFetch = [...pendingReviews, ...pendingSent].filter((request) => !fetchedTitleIdsRef.current.has(request.userMissionId));
    if (toFetch.length === 0) return;
    toFetch.forEach((request) => fetchedTitleIdsRef.current.add(request.userMissionId));

    Promise.all(toFetch.map((request) => getMissionById(request.userMissionId, request.squadId)))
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
  }, [pendingReviews, pendingSent, getMissionById]);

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

  useEffect(() => {
    if (squad?.id) void refreshLeads(squad.id);
  }, [squad?.id, refreshLeads]);

  function memberName(memberId: string): string {
    return members.find((member) => member.id === memberId)?.displayName?.trim() || 'A squadmate';
  }

  async function handleShareLead() {
    const input = {
      company: leadForm.company, role: leadForm.role,
      jobUrl: leadForm.jobUrl.trim() || null, note: leadForm.note.trim() || null, canRefer: leadForm.canRefer,
    };
    const validation = validateLeadInput(input);
    if (!validation.ok) {
      setLeadFormError(validation.message);
      return;
    }
    if (!squad) return;
    setLeadFormError(null);
    setIsSavingLead(true);
    try {
      await shareLead(squad.id, input);
      setLeadForm({ company: '', role: '', jobUrl: '', note: '', canRefer: false });
      setIsSharingLead(false);
    } catch (err) {
      setLeadFormError(userFacingMessage(err, 'Could not share that lead. Try again.'));
    } finally {
      setIsSavingLead(false);
    }
  }

  async function runLeadAction(leadId: string, action: () => Promise<unknown>) {
    setLeadActionError(null);
    setLeadBusyId(leadId);
    try {
      await action();
    } catch (err) {
      setLeadActionError({ leadId, message: userFacingMessage(err, 'Could not finish that. Try again.') });
    } finally {
      setLeadBusyId(null);
    }
  }

  async function handleRefresh() {
    setIsRefreshing(true);
    try {
      await Promise.all([refresh(), refreshNudges()]);
      if (squad?.id) await refreshLeads(squad.id);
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
        {squad ? (
          <AccessiblePressable style={styles.row} onPress={() => router.push('/sponsorship-board')}>
            <Text style={styles.rowTitle}>Sponsorship Board</Text>
            <Text style={styles.rowAction}>View</Text>
          </AccessiblePressable>
        ) : null}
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

            <Card>
              <View style={styles.cardHeader}>
                <Text accessibilityRole="header" style={styles.cardTitle}>Leads</Text>
                <Button label={isSharingLead ? 'Cancel' : '+ Share a lead'} variant="secondary"
                  disabledReason={isSavingLead ? 'Wait for the lead to finish saving.' : null}
                  onPress={() => { setIsSharingLead(!isSharingLead); setLeadFormError(null); }} />
              </View>
              {isSharingLead ? (
                <>
                  <TextField label="Company" accessibilityLabel="Company" value={leadForm.company}
                    disabledReason={isSavingLead ? 'Saving…' : null}
                    onChangeText={(company) => setLeadForm((form) => ({ ...form, company }))} />
                  <TextField label="Role" accessibilityLabel="Role" value={leadForm.role}
                    disabledReason={isSavingLead ? 'Saving…' : null}
                    onChangeText={(role) => setLeadForm((form) => ({ ...form, role }))} />
                  <TextField label="Job link (optional)" accessibilityLabel="Job link" placeholder="https://…"
                    value={leadForm.jobUrl} disabledReason={isSavingLead ? 'Saving…' : null}
                    onChangeText={(jobUrl) => setLeadForm((form) => ({ ...form, jobUrl }))} />
                  <TextField label="Note (optional)" accessibilityLabel="Note" value={leadForm.note}
                    disabledReason={isSavingLead ? 'Saving…' : null}
                    onChangeText={(note) => setLeadForm((form) => ({ ...form, note }))} />
                  <AccessibleSwitch label="I can refer for this role" value={leadForm.canRefer}
                    onValueChange={(canRefer) => setLeadForm((form) => ({ ...form, canRefer }))} />
                  {leadFormError ? <Text accessibilityRole="alert" style={styles.error}>{leadFormError}</Text> : null}
                  <Button label="Share lead" loading={isSavingLead} onPress={handleShareLead} />
                </>
              ) : null}
              {leadsLoading ? <ActivityIndicator color={colors.textMuted} /> : null}
              {leadsError ? <Text accessibilityRole="alert" style={styles.error}>{leadsError}</Text> : null}
              {(() => {
                const visibleLeads = leads.filter((lead) => isLeadVisibleByAge(lead.createdAt));
                if (!leadsLoading && visibleLeads.length === 0 && !leadsError) {
                  return <Text style={styles.empty}>No leads yet. Share one your squad can use.</Text>;
                }
                return visibleLeads.map((lead) => {
                  const isMine = lead.posterId === myId;
                  const busy = leadBusyId === lead.id;
                  const leadBusyReason = busy ? 'Wait for this to finish.' : null;
                  return (
                    <View key={lead.id} style={styles.leadCard}>
                      <View style={styles.cardHeader}>
                        <Text style={styles.rowTitle}>{lead.company} — {lead.role}</Text>
                        <Text style={styles.cardSubtitle}>{timeAgo(lead.createdAt)}</Text>
                      </View>
                      <Text style={styles.cardSubtitle}>
                        Shared by {memberName(lead.posterId)}{lead.canRefer ? ' · Can refer 🎯' : ''}
                      </Text>
                      {lead.note ? <Text style={styles.cardSubtitle}>{lead.note}</Text> : null}
                      {lead.jobUrl ? (
                        <Button label="Open job link" variant="secondary"
                          onPress={() => Linking.openURL(lead.jobUrl!).catch(() =>
                            setLeadActionError({ leadId: lead.id, message: 'Could not open that link.' }))} />
                      ) : null}
                      <View style={styles.cardHeader}>
                        {!isMine ? (
                          <Button label={lead.iAmInterested ? "I'm interested ✓" : "I'm interested"} variant="secondary"
                            disabledReason={leadBusyReason}
                            onPress={() => void runLeadAction(lead.id, () => toggleInterest(lead.id, !lead.iAmInterested))} />
                        ) : null}
                        <Text style={styles.cardSubtitle}>
                          {lead.interestedCount} {lead.interestedCount === 1 ? 'person' : 'people'} interested
                        </Text>
                      </View>
                      {isMine ? (
                        <>
                          {lead.interestedMembers.length === 0 ? (
                            <Text style={styles.cardSubtitle}>No one has said they're interested yet.</Text>
                          ) : lead.interestedMembers.map(({ memberId, referred }) => (
                            <View key={memberId} style={styles.cardHeader}>
                              <Text style={styles.cardSubtitle}>{memberName(memberId)}</Text>
                              {lead.canRefer ? (
                                <Button label={referred ? 'Referral sent ✓' : 'Referral sent'} variant="secondary"
                                  disabledReason={referred ? 'Already marked.' : leadBusyReason}
                                  onPress={() => void runLeadAction(lead.id, () => markReferral(lead.id, memberId))} />
                              ) : null}
                            </View>
                          ))}
                          <Button label="Delete lead" variant="secondary" disabledReason={leadBusyReason}
                            onPress={() => Alert.alert('Delete this lead?',
                              'Squadmates will no longer see it. Referrals already given are kept.', [
                                { text: 'Cancel', style: 'cancel' },
                                { text: 'Delete', style: 'destructive', onPress: () => void runLeadAction(lead.id, () => removeLead(lead.id)) },
                              ])} />
                        </>
                      ) : null}
                      {leadActionError?.leadId === lead.id ? (
                        <Text accessibilityRole="alert" style={styles.error}>{leadActionError.message}</Text>
                      ) : null}
                    </View>
                  );
                });
              })()}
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

        <RequestNudgeInbox notices={notices} onOpen={(notice) => {
          void seeNudge(notice.id);
          router.push(`/review/${notice.requestId}`);
        }} />

        {pendingSent.length > 0 ? (
          <>
            <Text accessibilityRole="header" style={styles.sectionLabel}>Requests you sent</Text>
            {nudgeError ? <Text accessibilityRole="alert" style={styles.error}>{nudgeError}</Text> : null}
            {pendingSent.map((request) => (
              <Card key={request.id}>
                <Text style={styles.rowTitle}>{reviewTitle(request.userMissionId, request.requesterId)}</Text>
                <Text style={styles.cardSubtitle}>Waiting for {requesterName(request.reviewerId)}</Text>
                <RequestNudgeButton state={nudgeStates[request.id]} ready={nudgesReady}
                  onNudge={() => sendNudge(request.id)} />
              </Card>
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
  leadCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.lg,
    gap: spacing.sm,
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
