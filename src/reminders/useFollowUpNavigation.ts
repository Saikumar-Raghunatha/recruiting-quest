// Opens Journey for the signed-in user when their follow-up alert is tapped.
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useEffectEvent } from 'react';

import { followUpFromResponse, supportsFollowUpNotifications } from './nativeNotifications';

export function useFollowUpNavigation(userId: string | null, onMainTabs: boolean) {
  const router = useRouter();
  const openJourney = useEffectEvent((key: string) => {
    const destination = { pathname: '/(tabs)/journey' as const, params: { followUpNudge: key } };
    // Tabs can't handle a stack pop. A modal above the tabs needs the pop to reuse them.
    if (onMainTabs) router.navigate(destination);
    else router.dismissTo(destination);
  });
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
      openJourney(key);
    }

    const listener = Notifications.addNotificationResponseReceivedListener(open);
    void Notifications.getLastNotificationResponseAsync().then(open).catch(() => undefined);
    return () => {
      active = false;
      listener.remove();
    };
  }, [userId]);
}
