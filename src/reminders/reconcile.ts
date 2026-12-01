// Keeps the device's pending follow-up notifications aligned with saved reminders.

import type { InterviewPrep } from '@/game/interview';

export const FOLLOW_UP_NOTIFICATION_PREFIX = 'rq-follow-up:';

export type FollowUpReminder = {
  userId: string;
  chatId: string;
  at: string;
  name: string;
  company: string;
  note: string | null;
  nudgeDismissed?: boolean;
  squadIds?: string[];
  nudges?: Record<string, { at: string; dismissed: boolean }>;
};

export type ApplicationFollowUp = {
  userId: string;
  applicationId: string;
  at: string;
  role: string;
  company: string;
};

export type InterviewFollowUp = {
  userId: string;
  interviewId: string;
  squadId: string;
  at: string;
  prep: InterviewPrep | null;
};

const INTERVIEW_PREP_CHECKLIST = 'Research the company. Have 2 stories ready. Bring 3 questions to ask. Test your video or route.';

type SavedApplicationReminder = {
  id: string; userId: string; role: string; company: string; followUpAt: string | null; followUpDone: boolean;
};

export function applicationFollowUps(entries: readonly SavedApplicationReminder[]): ApplicationFollowUp[] {
  return entries.flatMap(({ id, userId, role, company, followUpAt, followUpDone }) =>
    followUpAt && !followUpDone ? [{ applicationId: id, userId, role, company, at: followUpAt }] : []);
}

export type FollowUpNotification = {
  id: string;
  userId: string;
  at: string;
  title: string;
  note: string | null;
} & (
  | { chatId: string; applicationId?: never; interviewId?: never; squadId?: never }
  | { applicationId: string; chatId?: never; interviewId?: never; squadId?: never }
  | { interviewId: string; squadId: string; chatId?: never; applicationId?: never }
);

export type FollowUpPort = {
  list: () => Promise<FollowUpNotification[]>;
  schedule: (notification: FollowUpNotification) => Promise<void>;
  cancel: (id: string) => Promise<void>;
};

export async function reconcileFollowUps(
  port: FollowUpPort,
  reminders: readonly (FollowUpReminder | ApplicationFollowUp | InterviewFollowUp)[],
  canNotify: boolean,
  now = Date.now(),
): Promise<void> {
  const desired = new Map<string, FollowUpNotification>();
  if (canNotify) {
    for (const reminder of reminders) {
      const prefix = `${FOLLOW_UP_NOTIFICATION_PREFIX}${reminder.userId}:`;
      const base = { userId: reminder.userId, at: reminder.at };
      if ('interviewId' in reminder) {
        const interview = { userId: reminder.userId, interviewId: reminder.interviewId, squadId: reminder.squadId };
        const interviewAt = Date.parse(reminder.at);
        const interviewPrefix = `${prefix}interview:${reminder.interviewId}:`;
        const prepHours = reminder.prep === 'both' ? [24, 2]
          : reminder.prep === 'day' ? [24] : reminder.prep === 'hours' ? [2] : [];
        for (const hours of prepHours) {
          const id = `${interviewPrefix}prep-${hours}`;
          desired.set(id, { ...interview, id, at: new Date(interviewAt - hours * 3_600_000).toISOString(),
            title: 'Time to prep for your interview', note: INTERVIEW_PREP_CHECKLIST });
        }
        const id = `${interviewPrefix}reflect`;
        desired.set(id, { ...interview, id, at: new Date(interviewAt + 60_000).toISOString(),
          title: 'Log how it went', note: 'Jot down the questions while they’re fresh.' });
      } else if ('applicationId' in reminder) {
        const id = `${prefix}application:${reminder.applicationId}`;
        desired.set(id, { ...base, id, applicationId: reminder.applicationId,
          title: `Time to follow up on ${reminder.role} at ${reminder.company}`, note: null });
      } else {
        const id = `${prefix}${reminder.chatId}`;
        desired.set(id, { ...base, id, chatId: reminder.chatId,
          title: `Time to follow up with ${reminder.name}`, note: reminder.note?.trim() || null });
      }
    }
  }
  const pending = await port.list();
  const failures: unknown[] = [];
  for (const current of pending) {
    if (!current.id.startsWith(FOLLOW_UP_NOTIFICATION_PREFIX)) continue;
    const next = desired.get(current.id);
    if (next && next.at === current.at && next.title === current.title && next.note === current.note && next.squadId === current.squadId) {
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
