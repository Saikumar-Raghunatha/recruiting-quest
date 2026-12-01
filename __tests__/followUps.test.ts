// Exercises one-shot coffee chat reminder scheduling, replacement, and cancellation.
import { reconcileFollowUps, type FollowUpNotification, type FollowUpPort } from '@/reminders/reconcile';
import { followUpTime, quickFollowUp, snoozeFollowUp } from '@/game/followUp';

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
    id: 'rq-follow-up:user:chat', title: 'Time to follow up with Ada at Dell',
    note: entry.note, at: entry.at, userId: 'user', chatId: 'chat',
  }));
  await reconcileFollowUps(port, [entry], true, now.getTime());
  expect(schedule).toHaveBeenCalledTimes(1);
  expect(cancel).not.toHaveBeenCalled();
});

test('snoozing or editing notification content replaces the same identifier', async () => {
  const { port, schedule, cancel } = notificationPort();
  await reconcileFollowUps(port, [entry], true, now.getTime());
  const edited = { ...entry, company: 'Indeed', at: new Date(2026, 11, 5, 9).toISOString() };
  await reconcileFollowUps(port, [edited], true, now.getTime());
  expect(cancel).toHaveBeenCalledWith('rq-follow-up:user:chat');
  expect(schedule).toHaveBeenLastCalledWith(expect.objectContaining({
    id: 'rq-follow-up:user:chat', title: 'Time to follow up with Ada at Indeed', at: edited.at,
  }));
  expect(await port.list()).toHaveLength(1);
});

test.each([
  ['done or deleted', [], true, now.getTime()],
  ['disabled or denied', [entry], false, now.getTime()],
  ['overdue', [entry], true, new Date(2026, 11, 3).getTime()],
] as const)('%s cancels a pending notification', async (_reason, desired, canNotify, nextNow) => {
  const { port, schedule, cancel } = notificationPort();
  await reconcileFollowUps(port, [entry], true, now.getTime());
  await reconcileFollowUps(port, [...desired], canNotify, nextNow);
  expect(cancel).toHaveBeenCalledWith('rq-follow-up:user:chat');
  expect(schedule).toHaveBeenCalledTimes(1);
  expect(await port.list()).toEqual([]);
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
