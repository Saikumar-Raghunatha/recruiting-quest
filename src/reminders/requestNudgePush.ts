// Keeps optional native push registered for the current account and its reminder preference.

import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import storage from 'expo-sqlite/kv-store';
import { Platform } from 'react-native';

import { setRequestNudgeDevice } from '@/repo/requestNudgesRepo';
import { ensureFollowUpChannel } from './nativeNotifications';

const storageKey = 'request-nudge-push-device';

let registrationQueue: Promise<void> = Promise.resolve();
let registrationVersion = 0;

function updateRegistration(action: () => Promise<void>) {
  const update = registrationQueue.then(action);
  registrationQueue = update.catch(() => undefined);
  return update;
}

type Device = { userId: string; token: string };

function savedDevice(): Device | null {
  const raw = storage.getItemSync(storageKey);
  return raw ? JSON.parse(raw) as Device : null;
}

export async function syncRequestNudgePush(userId: string, allowed: boolean, isCurrent: () => boolean) {
  if ((Platform.OS !== 'android' && Platform.OS !== 'ios') || isRunningInExpoGo()) return;
  const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
  if (typeof projectId !== 'string' || !projectId || !isCurrent()) return;
  if (!allowed) return unregisterRequestNudgePush(userId);

  const version = ++registrationVersion;
  await ensureFollowUpChannel();
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  return updateRegistration(async () => {
    if (!isCurrent() || version !== registrationVersion) return;
    const previous = savedDevice();
    if (previous?.userId === userId && previous.token !== token) {
      await setRequestNudgeDevice(previous.token, false);
    }
    await setRequestNudgeDevice(token, true);
    storage.setItemSync(storageKey, JSON.stringify({ userId, token }));
  });
}

export function unregisterRequestNudgePush(userId: string) {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return Promise.resolve();
  registrationVersion += 1;
  return updateRegistration(async () => {
    const previous = savedDevice();
    if (previous?.userId !== userId) return;
    await setRequestNudgeDevice(previous.token, false);
    storage.removeItemSync(storageKey);
  });
}
