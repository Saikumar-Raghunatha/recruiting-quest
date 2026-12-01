// Checks warm and cold notification navigation for the signed-in account.
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import { followUpFromResponse } from '@/reminders/nativeNotifications';
import { useFollowUpNavigation } from '@/reminders/useFollowUpNavigation';

jest.mock('react', () => ({ ...jest.requireActual('react'), useEffect: jest.fn(), useEffectEvent: (callback: unknown) => callback }));
jest.mock('expo-router', () => ({ useRouter: jest.fn() }));
jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: jest.fn(),
  getLastNotificationResponseAsync: jest.fn(),
  clearLastNotificationResponseAsync: jest.fn(),
}));
jest.mock('@/reminders/nativeNotifications', () => ({
  supportsFollowUpNotifications: true,
  followUpFromResponse: jest.fn(),
}));

const response = { notification: { date: 123 } };
const dismissTo = jest.fn();
const navigate = jest.fn();
let onResponse: (value: typeof response) => void;
const getLastResponse = jest.mocked(Notifications.getLastNotificationResponseAsync);

beforeEach(() => {
  jest.clearAllMocks();
  (useRouter as jest.Mock).mockReturnValue({ dismissTo, navigate });
  (useEffect as jest.Mock).mockImplementation((effect) => effect());
  (Notifications.addNotificationResponseReceivedListener as jest.Mock).mockImplementation((listener) => {
    onResponse = listener;
    return { remove: jest.fn() };
  });
  (Notifications.clearLastNotificationResponseAsync as jest.Mock).mockResolvedValue(undefined);
  getLastResponse.mockResolvedValue(null);
  jest.mocked(followUpFromResponse).mockReturnValue({ userId: 'owner', chatId: 'chat', identifier: 'follow-up' });
});

test('a warm tab tap switches to Journey and a duplicate is consumed once', () => {
  useFollowUpNavigation('owner', true);
  onResponse(response);
  onResponse(response);
  expect(navigate).toHaveBeenCalledTimes(1);
  expect(dismissTo).not.toHaveBeenCalled();
  expect(navigate).toHaveBeenCalledWith({
    pathname: '/(tabs)/journey', params: { followUpNudge: 'follow-up:123' },
  });
  expect(Notifications.clearLastNotificationResponseAsync).toHaveBeenCalledTimes(1);
});

test('a tap from a stack screen dismisses to Journey', () => {
  useFollowUpNavigation('owner', false);
  onResponse(response);
  expect(dismissTo).toHaveBeenCalledWith({
    pathname: '/(tabs)/journey', params: { followUpNudge: 'follow-up:123' },
  });
  expect(navigate).not.toHaveBeenCalled();
});

test('a cold tap opens Journey once launch routing is ready', async () => {
  (getLastResponse as jest.Mock).mockResolvedValue(response);
  useFollowUpNavigation('owner', true);
  await Promise.resolve();
  expect(navigate).toHaveBeenCalledTimes(1);
});

test('a tap belonging to another account does not navigate', () => {
  useFollowUpNavigation('another-account', true);
  onResponse(response);
  expect(dismissTo).not.toHaveBeenCalled();
  expect(navigate).not.toHaveBeenCalled();
});

test('a cold interview nudge opens the saved round with its squad', async () => {
  jest.mocked(followUpFromResponse).mockReturnValue({
    userId: 'owner', interviewId: 'round', squadId: 'other-squad', identifier: 'interview-reflect',
  });
  (getLastResponse as jest.Mock).mockResolvedValue(response);
  useFollowUpNavigation('owner', true);
  await Promise.resolve();
  expect(navigate).toHaveBeenCalledWith({
    pathname: '/log-entry', params: { kind: 'interview', id: 'round', interviewSquad: 'other-squad' },
  });
});
