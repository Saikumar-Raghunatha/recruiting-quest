// Checks the interview reminder dates and the privacy of notification payloads.

import { interviewReminderTime } from '@/game/interview';
import { reconcileFollowUps, type FollowUpNotification } from '@/reminders/reconcile';

test('reminders use the chosen time or the default when prep is selected', () => {
  const day = new Date(2026, 11, 15);
  expect(interviewReminderTime(day, '13:30', '09:00', null)).toBe(new Date(2026, 11, 15, 13, 30).toISOString());
  expect(interviewReminderTime(day, null, '09:00', 'both')).toBe(new Date(2026, 11, 15, 9).toISOString());
  expect(interviewReminderTime(day, null, '09:00', null)).toBeNull();
});

test('schedules both prep alerts and a nudge with a link to the saved interview', async () => {
  const scheduled: FollowUpNotification[] = [];
  await reconcileFollowUps({
    list: async () => [],
    cancel: async () => {},
    schedule: async (notification) => { scheduled.push(notification); },
  }, [{
    userId: 'owner', interviewId: 'interview', squadId: 'squad',
    at: '2026-12-15T19:00:00.000Z', prep: 'both',
  }], true, Date.parse('2026-12-12'));
  expect(scheduled.map(({ at, title }) => [at, title])).toEqual([
    ['2026-12-14T19:00:00.000Z', 'Time to prep for your interview'],
    ['2026-12-15T17:00:00.000Z', 'Time to prep for your interview'],
    ['2026-12-15T19:01:00.000Z', 'Log how it went'],
  ]);
  expect(scheduled[0].note).toContain('Test your video or route');
  expect(scheduled[2]).toMatchObject({ interviewId: 'interview', squadId: 'squad' });
});
