// Exercises one-shot coffee chat reminder scheduling, replacement, and cancellation.
import { applicationFollowUps, reconcileFollowUps, type FollowUpNotification, type FollowUpPort } from '@/reminders/reconcile';
import { followUpTime, getJourneyFollowUps, quickFollowUp, snoozeFollowUp } from '@/game/followUp';

const now = new Date(2026, 10, 30, 16, 30);
const entry = { userId: 'user', chatId: 'chat', at: new Date(2026, 11, 2, 9).toISOString(),
  name: 'Ada', company: 'Dell', note: 'They moved from analytics into strategy.' };

function notificationPort() {
  const pending = new Map<string, FollowUpNotification>();
  const schedule = jest.fn(async (item: FollowUpNotification) => { pending.set(item.id, item); });
  const cancel = jest.fn(async (id: string) => { pending.delete(id); });
  const port: FollowUpPort = { list: async () => [...pending.values()], schedule, cancel };
  return { port, schedule, cancel };
}

test('schedules once and reuses the same pending notification after restart', async () => {
  const { port, schedule, cancel } = notificationPort();
  await reconcileFollowUps(port, [entry], true, now.getTime());
  expect(schedule).toHaveBeenCalledWith(expect.objectContaining({
    id: 'rq-follow-up:user:chat', title: 'Time to follow up with Ada',
    note: entry.note, at: entry.at, userId: 'user', chatId: 'chat',
  }));
  await reconcileFollowUps(port, [entry], true, now.getTime());
  expect(schedule).toHaveBeenCalledTimes(1);
  expect(cancel).not.toHaveBeenCalled();
});

test('snoozing or editing notification content replaces the same identifier', async () => {
  const { port, schedule, cancel } = notificationPort();
  await reconcileFollowUps(port, [entry], true, now.getTime());
  const edited = { ...entry, name: 'Avery', at: new Date(2026, 11, 5, 9).toISOString() };
  await reconcileFollowUps(port, [edited], true, now.getTime());
  expect(cancel).toHaveBeenCalledWith('rq-follow-up:user:chat');
  expect(schedule).toHaveBeenLastCalledWith(expect.objectContaining({
    id: 'rq-follow-up:user:chat', title: 'Time to follow up with Avery', at: edited.at,
  }));
  expect(await port.list()).toHaveLength(1);
});

test.each([
  ['done or deleted', [], true, now.getTime()],
  ['disabled or denied', [entry], false, now.getTime()],
] as const)('%s cancels a pending notification', async (_reason, desired, canNotify, nextNow) => {
  const { port, schedule, cancel } = notificationPort();
  await reconcileFollowUps(port, [entry], true, now.getTime());
  await reconcileFollowUps(port, [...desired], canNotify, nextNow);
  expect(cancel).toHaveBeenCalledWith('rq-follow-up:user:chat');
  expect(schedule).toHaveBeenCalledTimes(1);
  expect(await port.list()).toEqual([]);
});

test('leaves a matching OS alert pending at its deadline and does not recreate it after delivery', async () => {
  const { port, schedule, cancel } = notificationPort();
  const dueAt = Date.parse(entry.at);
  await reconcileFollowUps(port, [entry], true, now.getTime());
  await reconcileFollowUps(port, [entry], true, dueAt);
  expect(cancel).not.toHaveBeenCalled();
  expect(await port.list()).toHaveLength(1);

  // Simulate delivery by the OS by reconciling against an empty native queue.
  const afterDelivery = notificationPort();
  await reconcileFollowUps(afterDelivery.port, [entry], true, dueAt + 1);
  expect(afterDelivery.schedule).not.toHaveBeenCalled();
  expect(schedule).toHaveBeenCalledTimes(1);
});

test('switching accounts cancels prior follow-ups and keeps unrelated notifications', async () => {
  const { port, schedule, cancel } = notificationPort();
  await port.schedule({ id: 'unrelated', userId: '', chatId: '', at: entry.at, title: 'Other', note: null });
  await reconcileFollowUps(port, [entry], true, now.getTime());
  await reconcileFollowUps(port, [{ ...entry, userId: 'next' }], true, now.getTime());
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(cancel).toHaveBeenCalledWith('rq-follow-up:user:chat');
  expect(schedule).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'rq-follow-up:next:chat' }));
  expect((await port.list()).map(({ id }) => id)).toEqual(['unrelated', 'rq-follow-up:next:chat']);
});

test('a failed cancellation does not schedule a duplicate and is retried next time', async () => {
  const { port, schedule, cancel } = notificationPort();
  await reconcileFollowUps(port, [entry], true, now.getTime());
  cancel.mockRejectedValueOnce(new Error('busy'));
  const edited = { ...entry, note: 'Another note' };
  await expect(reconcileFollowUps(port, [edited], true, now.getTime())).rejects.toThrow();
  expect(schedule).toHaveBeenCalledTimes(1);
  await reconcileFollowUps(port, [edited], true, now.getTime());
  expect(schedule).toHaveBeenCalledTimes(2);
});

test('uses local calendar days and preset or default times', () => {
  expect(quickFollowUp(1, '18:00', now)).toEqual(new Date(2026, 11, 1, 9));
  expect(quickFollowUp(3, '14:15', now)).toEqual(new Date(2026, 11, 3, 14, 15));
  expect(snoozeFollowUp(new Date(2026, 10, 29, 9), 1, now)).toEqual(new Date(2026, 11, 1, 9));
  expect(snoozeFollowUp(new Date(2026, 11, 2, 9), 3, now)).toEqual(new Date(2026, 11, 5, 9));
  expect(followUpTime('24:00')).toBeNull();
  expect(followUpTime('9:05')).toBe('09:05');
});

test('Journey surfaces only due, non-dismissed reminders in deadline order', () => {
  const future = entry;
  const dueNow = { ...entry, chatId: 'due-now', at: now.toISOString() };
  const overdue = { ...entry, chatId: 'overdue', at: new Date(2026, 10, 28).toISOString() };
  const dismissed = { ...overdue, chatId: 'dismissed', nudgeDismissed: true };
  const snoozed = { ...overdue, at: snoozeFollowUp(new Date(overdue.at), 1, now).toISOString() };

  expect(getJourneyFollowUps([future, dueNow, dismissed, overdue], true, now.getTime())).toEqual({
    due: [overdue, dueNow], nextAt: Date.parse(future.at),
  });
  expect(getJourneyFollowUps([snoozed, future], true, now.getTime())).toEqual({
    due: [], nextAt: Date.parse(snoozed.at),
  });
  expect(getJourneyFollowUps([overdue, future], false, now.getTime())).toEqual({ due: [], nextAt: null });
  expect(getJourneyFollowUps([], true, now.getTime())).toEqual({ due: [], nextAt: null });
});

test('updates scheduled notifications with the old title without duplicating them', async () => {
  const { port, schedule, cancel } = notificationPort();
  const id = 'rq-follow-up:user:chat';
  await port.schedule({
    id, title: 'Time to follow up with Ada at Dell', note: entry.note,
    at: entry.at, userId: entry.userId, chatId: entry.chatId,
  });
  await reconcileFollowUps(port, [entry], true, now.getTime());
  expect(cancel).toHaveBeenCalledWith(id);
  expect(schedule).toHaveBeenLastCalledWith(expect.objectContaining({ id, title: 'Time to follow up with Ada' }));
  expect(await port.list()).toHaveLength(1);
});

test('application reminders share the queue and cancel on completion or deletion', async () => {
  const { port, schedule, cancel } = notificationPort();
  const application = { userId: entry.userId, id: entry.chatId, company: 'Dell', role: 'Engineer',
    followUpAt: entry.at, followUpDone: false };
  const desired = [entry, ...applicationFollowUps([application])];
  await reconcileFollowUps(port, desired, true, now.getTime());
  await reconcileFollowUps(port, desired, true, now.getTime());
  expect(schedule).toHaveBeenCalledTimes(2);
  const id = 'rq-follow-up:user:application:chat';
  expect(schedule).toHaveBeenLastCalledWith(expect.objectContaining({ id, title: 'Time to follow up on Engineer at Dell' }));
  const snoozed = { ...application, role: 'Designer', followUpAt: new Date(2026, 11, 5, 14).toISOString() };
  await reconcileFollowUps(port, [entry, ...applicationFollowUps([snoozed])], true, now.getTime());
  expect(schedule).toHaveBeenLastCalledWith(expect.objectContaining({
    id, title: 'Time to follow up on Designer at Dell', at: snoozed.followUpAt,
  }));
  await reconcileFollowUps(port, [entry, ...applicationFollowUps([{ ...snoozed, followUpDone: true }])], true, now.getTime());
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(await port.list()).toHaveLength(1);
  await reconcileFollowUps(port, desired, true, now.getTime());
  await reconcileFollowUps(port, [entry], true, now.getTime());
  expect(cancel).toHaveBeenCalledTimes(3);
  expect(await port.list()).toHaveLength(1);
  await reconcileFollowUps(port, desired, false, now.getTime());
  expect(await port.list()).toHaveLength(0);
});
