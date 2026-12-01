// Opens the signed-in user's coffee chat when its notification is tapped.
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import { followUpFromResponse, supportsFollowUpNotifications } from './nativeNotifications';

export function useFollowUpNavigation(userId: string | null) {
  const router = useRouter();
  useEffect(() => {
    if (!userId || !supportsFollowUpNotifications) return;
    let active = true;
    let handled: string | undefined;

    function open(response: Notifications.NotificationResponse | null) {
      if (!active || !response) return;
      const target = followUpFromResponse(response);
      if (!target || target.userId !== userId) return;
      const key = `${target.identifier}:${response.notification.date}`;
      if (key === handled) return;
      handled = key;
      void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
      router.push({ pathname: '/log-entry', params: { kind: 'coffee_chat', id: target.chatId, reminder: '1' } });
    }

    const listener = Notifications.addNotificationResponseReceivedListener(open);
    void Notifications.getLastNotificationResponseAsync().then(open).catch(() => undefined);
    return () => {
      active = false;
      listener.remove();
    };
  }, [router, userId]);
}
