// Adapts Expo's local notification and tap APIs for follow-up reminders.
import * as Notifications from 'expo-notifications';
import storage from 'expo-sqlite/kv-store';
import { Platform } from 'react-native';

import { FOLLOW_UP_NOTIFICATION_PREFIX, type FollowUpPort } from './reconcile';

const channelId = 'coffee-chat-follow-ups';
const askedOnAndroidKey = 'coffee-chat-notification-permission-requested';

export const supportsFollowUpNotifications = Platform.OS === 'ios' || Platform.OS === 'android';

export function configureFollowUpNotifications() {
  if (!supportsFollowUpNotifications) return;
  Notifications.setNotificationHandler({
    handleNotification: async ({ request }) => {
      const followUp = request.identifier.startsWith(FOLLOW_UP_NOTIFICATION_PREFIX);
      return { shouldShowBanner: followUp, shouldShowList: followUp, shouldPlaySound: followUp && Platform.OS === 'android', shouldSetBadge: false };
    },
  });
}

export type FollowUpPermission = 'unknown' | 'allowed' | 'ask' | 'denied' | 'unavailable';

function permissionStatus(result: Notifications.NotificationPermissionsStatus): FollowUpPermission {
  if (result.status === 'granted' || result.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
    || result.ios?.status === Notifications.IosAuthorizationStatus.EPHEMERAL) return 'allowed';
  return result.status === 'undetermined' && result.canAskAgain ? 'ask' : 'denied';
}

export async function ensureFollowUpChannel() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(channelId, {
      name: 'Follow-up reminders',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
}

export async function getFollowUpPermission(): Promise<FollowUpPermission> {
  if (!supportsFollowUpNotifications) return 'unavailable';
  const result = await Notifications.getPermissionsAsync();
  const status = permissionStatus(result);
  if (Platform.OS === 'android') {
    if (status === 'allowed') {
      const channel = await Notifications.getNotificationChannelAsync(channelId);
      if (channel?.importance === Notifications.AndroidImportance.NONE) return 'denied';
    } else if (result.canAskAgain && storage.getItemSync(askedOnAndroidKey) !== 'yes') {
      // A fresh Android 13+ install can report denied before its first prompt.
      return 'ask';
    }
  }
  return status;
}

export async function requestFollowUpPermission(): Promise<FollowUpPermission> {
  if (!supportsFollowUpNotifications) return 'unavailable';
  await ensureFollowUpChannel();
  const result = await Notifications.requestPermissionsAsync();
  if (Platform.OS === 'android') storage.setItemSync(askedOnAndroidKey, 'yes');
  return permissionStatus(result);
}

export const followUpNotificationPort: FollowUpPort = {
  async list() {
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    return pending.filter(({ identifier }) => identifier.startsWith(FOLLOW_UP_NOTIFICATION_PREFIX))
      .map(({ identifier, content }) => ({
        id: identifier,
        userId: String(content.data?.userId ?? ''),
        ...(typeof content.data?.interviewId === 'string' && typeof content.data?.squadId === 'string'
          ? { interviewId: content.data.interviewId, squadId: content.data.squadId }
          : typeof content.data?.applicationId === 'string'
          ? { applicationId: content.data.applicationId }
          : { chatId: String(content.data?.chatId ?? '') }),
        at: String(content.data?.at ?? ''),
        title: content.title ?? '',
        note: content.subtitle || content.body || null,
      }));
  },
  async schedule({ id, title, note, at, userId, chatId, applicationId, interviewId, squadId }) {
    await ensureFollowUpChannel();
    if (Date.parse(at) <= Date.now()) return;
    await Notifications.scheduleNotificationAsync({
      identifier: id,
      content: {
        title,
        body: note ?? undefined,
        data: { userId, at, ...(interviewId ? { interviewId, squadId } : applicationId ? { applicationId } : { chatId }) },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(at),
        ...(Platform.OS === 'android' ? { channelId } : {}),
      },
    });
  },
  async cancel(id) {
    await Notifications.cancelScheduledNotificationAsync(id);
  },
};

export function followUpFromResponse(response: Notifications.NotificationResponse) {
  const { identifier, content } = response.notification.request;
  if (!identifier.startsWith(FOLLOW_UP_NOTIFICATION_PREFIX)
    || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return null;
  const { userId, chatId, interviewId, squadId } = content.data ?? {};
  if (typeof userId !== 'string') return null;
  if (typeof interviewId === 'string' && interviewId && typeof squadId === 'string' && squadId) {
    return { userId, interviewId, squadId, identifier };
  }
  return typeof chatId === 'string' && chatId ? { userId, chatId, identifier } : null;
}

export function requestNudgeFromResponse(response: Notifications.NotificationResponse) {
  if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return null;
  const data = response.notification.request.content.data;
  if (data?.kind !== 'request-nudge') return null;
  const { userId, noticeId, requestId } = data;
  return typeof userId === 'string' && typeof noticeId === 'string' && typeof requestId === 'string'
    ? { userId, noticeId, requestId } : null;
}
