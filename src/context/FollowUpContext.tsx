// Persists and reconciles follow-up reminders for the signed-in account on this device.
import storage from 'expo-sqlite/kv-store';
import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState, Linking } from 'react-native';

import { useAuth } from '@/context/AuthContext';
import { useGame } from '@/context/GameContext';
import { useSquad } from '@/context/SquadContext';
import { mergeChatReminders } from '@/game/logDuplicates';
import { followUpTime, snoozeFollowUp } from '@/game/followUp';
import { listApplicationReminderEntries, listCoffeeChatReminderEntries, listMyInterviews, markCoffeeChatThankYouSent, type Application, type CoffeeChat, type Interview } from '@/repo/logsRepo';
import {
  configureFollowUpNotifications, followUpNotificationPort, getFollowUpPermission,
  requestFollowUpPermission, supportsFollowUpNotifications, type FollowUpPermission,
} from '@/reminders/nativeNotifications';
import { unregisterRequestNudgePush } from '@/reminders/requestNudgePush';
import { applicationFollowUps, reconcileFollowUps, type ApplicationFollowUp, type FollowUpReminder, type InterviewFollowUp } from '@/reminders/reconcile';

type FollowUpData = {
  enabled: boolean;
  defaultTime: string;
  reminders: FollowUpReminder[];
  applicationReminders: ApplicationFollowUp[];
  interviewReminders: InterviewFollowUp[];
};
type ChatDetails = Pick<CoffeeChat, 'id' | 'userId' | 'personName' | 'company' | 'notes' | 'thankYouSent' | 'squadIds'>;

const defaults: FollowUpData = { enabled: true, defaultTime: '09:00', reminders: [], applicationReminders: [], interviewReminders: [] };
// Keep the existing key so the saved switch value and coffee chat reminders carry over.
const storageKey = (userId: string) => `coffee-chat-reminders:${userId}`;

function readData(userId: string): FollowUpData {
  const raw = storage.getItemSync(storageKey(userId));
  if (!raw) return defaults;
  const data: Partial<FollowUpData> = JSON.parse(raw);
  return {
    enabled: typeof data.enabled === 'boolean' ? data.enabled : defaults.enabled,
    defaultTime: typeof data.defaultTime === 'string' ? followUpTime(data.defaultTime) ?? defaults.defaultTime : defaults.defaultTime,
    reminders: Array.isArray(data.reminders) ? data.reminders.filter((row) =>
      row && row.userId === userId && typeof row.chatId === 'string' && typeof row.at === 'string'
      && Number.isFinite(Date.parse(row.at)) && typeof row.name === 'string' && typeof row.company === 'string'
      && (row.note === null || typeof row.note === 'string')) : [],
    applicationReminders: Array.isArray(data.applicationReminders) ? data.applicationReminders.filter((row) =>
      row && row.userId === userId && typeof row.applicationId === 'string' && typeof row.at === 'string'
      && Number.isFinite(Date.parse(row.at)) && typeof row.role === 'string' && typeof row.company === 'string') : [],
    interviewReminders: Array.isArray(data.interviewReminders) ? data.interviewReminders.filter((row) =>
      row && row.userId === userId && typeof row.interviewId === 'string' && typeof row.squadId === 'string'
      && Number.isFinite(Date.parse(row.at))) : [],
  };
}

type FollowUpContextValue = FollowUpData & {
  journeyReminders: FollowUpReminder[];
  permission: FollowUpPermission;
  error: string | null;
  askPermission: () => Promise<void>;
  openSettings: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<void>;
  setDefaultTime: (time: string) => void;
  updateReminder: (chat: ChatDetails, at?: string) => void;
  removeReminder: (chatId: string) => void;
  syncInterviewReminder: (id: string, interview?: Interview) => void;
  syncApplicationReminder: (id: string, application?: Application) => void;
  mergeLogReminders: (entry: Application | CoffeeChat, removed: string[], beforeMerge?: FollowUpReminder[]) => void;
  markDone: (squadId: string, chatId: string) => Promise<void>;
  updateJourneyNudge: (squadId: string, chatId: string, at: string, action: 'snooze' | 'dismiss') => void;
  clearReminders: (squadId: string) => void;
  refreshNotifications: () => void;
  refreshSavedChats: () => Promise<void>;
};

const FollowUpContext = createContext<FollowUpContextValue | null>(null);

export function FollowUpProvider({ children }: { children: ReactNode }) {
  const { session, isLoading, sessionError } = useAuth();
  const userId = session?.user.id ?? null;
  const { profile } = useGame();
  const { squads } = useSquad();
  const squadId = profile?.squadId;
  const account = useRef(userId);
  const [saved, setSaved] = useState<{ userId: string; data: FollowUpData } | null>(null);
  const [permission, setPermission] = useState<FollowUpPermission>('unknown');
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const permissionRequest = useRef<Promise<void> | null>(null);
  const applicationVersion = useRef(0);
  const interviewVersion = useRef(0);
  const activeSquadIds = useRef<string[] | null>(null);
  const loaded = useMemo(() => {
    try {
      return { data: userId ? readData(userId) : defaults, error: null };
    } catch {
      return { data: defaults, error: 'Could not read follow-up reminders on this device.' };
    }
  }, [userId]);
  const data = saved?.userId === userId ? saved?.data ?? loaded.data : loaded.data;

  const refreshNotifications = useCallback(() => {
    if (!supportsFollowUpNotifications) {
      setPermission('unavailable');
      return;
    }
    queue.current = queue.current.then(async () => {
      const currentUser = account.current;
      try {
        const current = currentUser ? readData(currentUser) : defaults;
        const status = await getFollowUpPermission();
        if (account.current !== currentUser) return;
        setPermission(status);
        const interviewReminders = current.interviewReminders.filter((row) =>
          activeSquadIds.current === null || activeSquadIds.current.includes(row.squadId));
        await reconcileFollowUps(followUpNotificationPort, [...current.reminders, ...current.applicationReminders, ...interviewReminders],
          Boolean(currentUser && current.enabled && status === 'allowed'));
        if (account.current === currentUser) setNotificationError(null);
      } catch {
        if (account.current === currentUser) setNotificationError('Could not update phone notifications. Your reminders stay in Log.');
      }
    });
  }, []);

  const refreshWhenActive = useEffectEvent(() => {
    refreshNotifications();
    void refreshSavedChats();
    void refreshSavedApplications();
    void refreshSavedInterviews();
  });
  useEffect(() => {
    configureFollowUpNotifications();
  }, []);
  useEffect(() => {
    if (isLoading || sessionError) return;
    account.current = userId;
    refreshWhenActive();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshWhenActive();
    });
    return () => subscription.remove();
  }, [userId, isLoading, sessionError]);

  const activeSquadKey = squads.length ? JSON.stringify(squads.filter((squad) => !squad.archivedAt).map((squad) => squad.id).sort()) : null;
  useEffect(() => {
    activeSquadIds.current = activeSquadKey ? JSON.parse(activeSquadKey) : null;
    refreshNotifications();
  }, [activeSquadKey, refreshNotifications, userId]);

  const write = useCallback((change: (current: FollowUpData) => FollowUpData) => {
    if (!userId) return;
    const current = readData(userId);
    const next = change(current);
    if (next === current) return;
    storage.setItemSync(storageKey(userId), JSON.stringify(next));
    if (account.current === userId) {
      setSaved({ userId, data: next });
      refreshNotifications();
    }
  }, [refreshNotifications, userId]);

  const refreshSavedChats = useCallback(async () => {
    if (!userId) return;
    try {
      const snapshot = new Map(readData(userId).reminders.map((row) => [row.chatId, JSON.stringify(row)]));
      if (snapshot.size === 0) return;
      const chats = new Map((await listCoffeeChatReminderEntries(userId)).map((row) => [row.id, row]));
      if (account.current !== userId) return;
      write((current) => {
        let changed = false;
        const reminders = current.reminders.flatMap((row) => {
          // Keep changes made while the network request was in flight.
          if (snapshot.get(row.chatId) !== JSON.stringify(row)) return [row];
          const chat = chats.get(row.chatId);
          if (!chat || chat.thankYouSent) {
            changed = true;
            return [];
          }
          if (row.name === chat.personName && row.company === chat.company && row.note === chat.notes
            && row.squadIds?.join() === chat.squadIds.join()) return [row];
          changed = true;
          return [{ ...row, name: chat.personName, company: chat.company, note: chat.notes, squadIds: chat.squadIds }];
        });
        return changed ? { ...current, reminders } : current;
      });
    } catch {
      // Keep local reminders when the saved chats are temporarily unavailable.
    }
  }, [userId, write]);

  function toInterviewReminder(interview: Interview): InterviewFollowUp[] {
    const { id, userId: owner, squadIds, reminderAt, prep, createdAt } = interview;
    if (!squadIds.length || !reminderAt || Date.parse(reminderAt) <= Date.parse(createdAt)) return [];
    const target = squadIds.find((id) => activeSquadIds.current?.includes(id)) ?? squadIds[0];
    return [{ userId: owner, interviewId: id, squadId: target, at: reminderAt, prep }];
  }

  async function refreshSavedInterviews() {
    if (!userId) return;
    const version = ++interviewVersion.current;
    try {
      const interviews = await listMyInterviews(userId, null);
      if (account.current !== userId || interviewVersion.current !== version) return;
      const interviewReminders = interviews.flatMap(toInterviewReminder);
      write((current) => JSON.stringify(current.interviewReminders) === JSON.stringify(interviewReminders)
        ? current : { ...current, interviewReminders });
    } catch {
      // Keep the last saved schedule when the connection is unavailable.
    }
  }

  function syncInterviewReminder(id: string, interview?: Interview) {
    interviewVersion.current += 1;
    try {
      write((current) => ({
        ...current,
        interviewReminders: [
          ...current.interviewReminders.filter((row) => row.interviewId !== id),
          ...(interview ? toInterviewReminder(interview) : []),
        ],
      }));
    } catch {
      setNotificationError('Could not update phone notifications. Your interview is saved in Log.');
    }
    void refreshSavedInterviews();
  }

  async function refreshSavedApplications() {
    if (!userId) return;
    const version = ++applicationVersion.current;
    try {
      const applications = await listApplicationReminderEntries(userId);
      if (account.current !== userId || applicationVersion.current !== version) return;
      const applicationReminders = applicationFollowUps(applications);
      write((current) => JSON.stringify(applicationReminders) === JSON.stringify(current.applicationReminders)
        ? current : { ...current, applicationReminders });
    } catch {
      // Keep the device queue when saved applications are temporarily unavailable.
    }
  }

  function syncApplicationReminder(id: string, application?: Application) {
    if (!userId || account.current !== userId || (application && application.userId !== userId)) return;
    applicationVersion.current += 1;
    try {
      const updated = application ? applicationFollowUps([application]) : [];
      write((current) => ({
        ...current,
        applicationReminders: [...current.applicationReminders.filter((row) => row.applicationId !== id), ...updated],
      }));
    } catch {
      setNotificationError('Could not update phone notifications. Your reminders stay in Log.');
    }
  }

  function mergeLogReminders(entry: Application | CoffeeChat, removed: string[], beforeMerge: FollowUpReminder[] = []) {
    if (!userId || account.current !== userId || entry.userId !== userId) return;
    const ids = new Set([entry.id, ...removed]);
    try {
      if ('followUpDone' in entry) {
        applicationVersion.current += 1;
        write((current) => ({
          ...current,
          applicationReminders: [
            ...current.applicationReminders.filter((row) => !ids.has(row.applicationId)),
            ...applicationFollowUps([entry]),
          ],
        }));
      } else {
        write((current) => {
          // A concurrent refresh may have already removed a deleted chat from the local queue.
          const restored = beforeMerge.filter((row) => ids.has(row.chatId)
            && !current.reminders.some((saved) => saved.chatId === row.chatId));
          const reminders = mergeChatReminders([...current.reminders, ...restored], entry.id, removed);
          return { ...current, reminders: reminders.map((row) => row.chatId === entry.id
            ? { ...row, name: entry.personName, company: entry.company, note: entry.notes, squadIds: entry.squadIds }
            : row) };
        });
      }
    } catch {
      setNotificationError('Could not update phone notifications. Your reminders stay in Log.');
    }
  }

  function askPermission(): Promise<void> {
    if (permissionRequest.current) return permissionRequest.current;
    const request = (async () => {
      try {
        if (!userId || !readData(userId).enabled || !supportsFollowUpNotifications) return;
        const status = await getFollowUpPermission();
        if (status !== 'ask') {
          setPermission(status);
          return;
        }
        const accepted = await new Promise<boolean>((resolve) => {
          Alert.alert('Follow-up reminders', 'Allow notifications to get a nudge when it’s time to follow up.',
            [
              { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
              { text: 'Continue', onPress: () => resolve(true) },
            ], { cancelable: true, onDismiss: () => resolve(false) });
        });
        if (account.current !== userId) return;
        const result = accepted ? await requestFollowUpPermission() : 'ask';
        if (account.current !== userId) return;
        setPermission(result);
        refreshNotifications();
      } catch {
        setNotificationError('Could not check notification permission. You can still use reminders in Log.');
      }
    })().finally(() => { permissionRequest.current = null; });
    permissionRequest.current = request;
    return request;
  }

  async function openSettings() {
    try {
      await Linking.openSettings();
    } catch {
      setNotificationError('Could not open device settings. Open your phone’s Settings app to allow notifications.');
    }
  }

  function updateReminder(chat: ChatDetails, at?: string) {
    if (chat.userId !== userId) return;
    write((current) => {
      const existing = current.reminders.find((row) => row.chatId === chat.id);
      const nextTime = at ?? existing?.at;
      if (!nextTime || (chat.thankYouSent && !existing)) return current;
      const remaining = current.reminders.filter((row) => row.chatId !== chat.id);
      if (chat.thankYouSent) return { ...current, reminders: remaining };
      return { ...current, reminders: [...remaining, {
        userId: chat.userId, chatId: chat.id, at: nextTime, squadIds: chat.squadIds,
        name: chat.personName, company: chat.company, note: chat.notes,
        nudgeDismissed: existing?.at === nextTime ? existing.nudgeDismissed : undefined,
        nudges: existing?.at === nextTime ? existing.nudges : undefined,
      }] };
    });
  }

  function updateJourneyNudge(targetSquad: string, chatId: string, at: string, action: 'snooze' | 'dismiss') {
    write((current) => {
      const reminder = current.reminders.find((row) => row.chatId === chatId && row.squadIds?.includes(targetSquad));
      if (!reminder || !current.enabled) return current;
      const previous = reminder.nudges?.[targetSquad];
      if ((previous?.at ?? reminder.at) !== at) return current;
      const nextTime = action === 'snooze' ? snoozeFollowUp(new Date(at), 1).toISOString() : at;
      const next = {
        ...reminder,
        // The phone notification follows the only membership's snooze. A multi-squad
        // nudge can be snoozed independently while the underlying reminder stays saved.
        at: reminder.squadIds?.length === 1 ? nextTime : reminder.at,
        nudges: { ...reminder.nudges, [targetSquad]: { at: nextTime, dismissed: action === 'dismiss' } },
      };
      return { ...current, reminders: current.reminders.map((row) => row === reminder ? next : row) };
    });
  }

  function removeReminder(chatId: string) {
    write((current) => {
      const remaining = current.reminders.filter((row) => row.chatId !== chatId);
      return remaining.length === current.reminders.length ? current : { ...current, reminders: remaining };
    });
  }

  const reminders = useMemo(() => data.reminders.filter((row) => squadId && row.squadIds?.includes(squadId)),
    [data.reminders, squadId]);
  const journeyReminders = useMemo(() => reminders.map((row) => {
    const nudge = squadId ? row.nudges?.[squadId] : undefined;
    return { ...row, at: nudge?.at ?? row.at, nudgeDismissed: nudge?.dismissed ?? row.nudgeDismissed };
  }), [reminders, squadId]);

  return (
    <FollowUpContext.Provider value={{
      ...data, reminders, journeyReminders, permission, error: loaded.error ?? notificationError,
      askPermission, openSettings, refreshNotifications, refreshSavedChats, updateReminder, removeReminder, syncApplicationReminder, syncInterviewReminder, mergeLogReminders, updateJourneyNudge,
      markDone: async (targetSquad, chatId) => {
        if (!userId) return;
        await markCoffeeChatThankYouSent(userId, targetSquad, chatId);
        removeReminder(chatId);
      },
      setEnabled: async (enabled) => {
        if (!enabled && userId) await unregisterRequestNudgePush(userId);
        write((current) => ({ ...current, enabled }));
      },
      setDefaultTime: (defaultTime) => write((current) => ({ ...current, defaultTime })),
      clearReminders: (targetSquad) => {
        write((current) => ({
          ...current,
          reminders: current.reminders.flatMap((row) => {
            if (!row.squadIds?.includes(targetSquad)) return [row];
            const remaining = row.squadIds.filter((id) => id !== targetSquad);
            if (!remaining.length) return [];
            const nudges = { ...row.nudges };
            delete nudges[targetSquad];
            return [{ ...row, squadIds: remaining, nudges }];
          }),
        }));
        void refreshSavedApplications();
        void refreshSavedInterviews();
      },
    }}>
      {children}
    </FollowUpContext.Provider>
  );
}

export function useFollowUps() {
  const value = useContext(FollowUpContext);
  if (!value) throw new Error('useFollowUps must be used inside FollowUpProvider.');
  return value;
}
