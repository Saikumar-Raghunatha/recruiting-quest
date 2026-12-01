// Checks Expo notification content, tap metadata, and first-use Android permissions.
import * as Notifications from 'expo-notifications';
import storage from 'expo-sqlite/kv-store';
import { Platform } from 'react-native';

import { followUpFromResponse, followUpNotificationPort, getFollowUpPermission, requestFollowUpPermission } from '@/reminders/nativeNotifications';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('expo-sqlite/kv-store', () => ({
  __esModule: true,
  default: { getItemSync: jest.fn(), setItemSync: jest.fn() },
}));
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getNotificationChannelAsync: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(),
  AndroidImportance: { NONE: 0, HIGH: 4 },
  IosAuthorizationStatus: { PROVISIONAL: 3, EPHEMERAL: 4 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  DEFAULT_ACTION_IDENTIFIER: 'default',
}));

const item = {
  id: 'rq-follow-up:owner:chat', userId: 'owner', chatId: 'chat', at: '2099-12-02T15:00:00.000Z',
  title: 'Time to follow up with Ada at Dell', note: 'She mentioned her move into strategy.',
};

test('prompts on a fresh Android install and shows denial after an explicit request', async () => {
  Platform.OS = 'android';
  const response = { status: 'denied', granted: false, canAskAgain: true };
  (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue(response);
  (Notifications.requestPermissionsAsync as jest.Mock).mockResolvedValue(response);
  (storage.getItemSync as jest.Mock).mockReturnValue(null);
  await expect(getFollowUpPermission()).resolves.toBe('ask');

  await expect(requestFollowUpPermission()).resolves.toBe('denied');
  expect(storage.setItemSync).toHaveBeenCalledWith('coffee-chat-notification-permission-requested', 'yes');
  (storage.getItemSync as jest.Mock).mockReturnValue('yes');
  await expect(getFollowUpPermission()).resolves.toBe('denied');
});

test.each(['android', 'ios'] as const)('schedules the note and tap metadata on %s', async (platform) => {
  Platform.OS = platform;
  await followUpNotificationPort.schedule(item);
  expect(Notifications.scheduleNotificationAsync).toHaveBeenLastCalledWith({
    identifier: item.id,
    content: {
      title: item.title,
      body: platform === 'android' ? item.note : undefined,
      subtitle: platform === 'ios' ? item.note : undefined,
      data: { userId: item.userId, chatId: item.chatId, at: item.at },
    },
    trigger: {
      type: 'date', date: new Date(item.at),
      ...(platform === 'android' ? { channelId: 'coffee-chat-follow-ups' } : {}),
    },
  });
  await followUpNotificationPort.cancel(item.id);
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(item.id);
});

test('opens the coffee chat only for a follow-up tap', () => {
  const response: Notifications.NotificationResponse = {
    actionIdentifier: 'default',
    notification: { date: Date.parse(item.at), request: {
      identifier: item.id,
      trigger: null,
      content: { title: item.title, body: item.note, subtitle: null, categoryIdentifier: null, sound: null, threadIdentifier: null,
        data: { userId: item.userId, chatId: item.chatId } },
    } },
  };
  expect(followUpFromResponse(response)).toEqual({ userId: item.userId, chatId: item.chatId, identifier: item.id });
  expect(followUpFromResponse({ ...response, actionIdentifier: 'other' })).toBeNull();
});
