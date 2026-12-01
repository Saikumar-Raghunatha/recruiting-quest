// Keeps the device's pending coffee chat notifications aligned with saved reminders.

export const FOLLOW_UP_NOTIFICATION_PREFIX = 'rq-follow-up:';

export type FollowUpReminder = {
  userId: string;
  chatId: string;
  at: string;
  name: string;
  company: string;
  note: string | null;
  nudgeDismissed?: boolean;
};

export type FollowUpNotification = {
  id: string;
  userId: string;
  chatId: string;
  at: string;
  title: string;
  note: string | null;
};

export type FollowUpPort = {
  list: () => Promise<FollowUpNotification[]>;
  schedule: (notification: FollowUpNotification) => Promise<void>;
  cancel: (id: string) => Promise<void>;
};

export async function reconcileFollowUps(
  port: FollowUpPort,
  reminders: FollowUpReminder[],
  canNotify: boolean,
  now = Date.now(),
): Promise<void> {
  const desired = new Map<string, FollowUpNotification>();
  if (canNotify) {
    for (const reminder of reminders) {
      const id = `${FOLLOW_UP_NOTIFICATION_PREFIX}${reminder.userId}:${reminder.chatId}`;
      desired.set(id, {
        id, userId: reminder.userId, chatId: reminder.chatId, at: reminder.at,
        title: `Time to follow up with ${reminder.name}`,
        note: reminder.note?.trim() || null,
      });
    }
  }
  const pending = await port.list();
  const failures: unknown[] = [];
  for (const current of pending) {
    if (!current.id.startsWith(FOLLOW_UP_NOTIFICATION_PREFIX)) continue;
    const next = desired.get(current.id);
    if (next && next.at === current.at && next.title === current.title && next.note === current.note) {
      desired.delete(current.id);
      continue;
    }
    try {
      await port.cancel(current.id);
    } catch (error) {
      desired.delete(current.id);
      failures.push(error);
    }
  }
  for (const notification of desired.values()) {
    // Let matching pending alerts deliver, while avoiding a second alert for an elapsed time.
    if (!(Date.parse(notification.at) > now)) continue;
    try {
      await port.schedule(notification);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) throw new Error('Could not update all follow-up notifications.', { cause: failures[0] });
}
