// Checks the requester’s time and limit labels for a pending request.

import { requestNudgeButton } from '@/game/requestNudges';

const lastAt = '2026-12-01T15:00:00.000Z';
const plus = (hours: number) => Date.parse(lastAt) + hours * 3_600_000;

test('a fresh request can be nudged', () => {
  expect(requestNudgeButton(undefined, plus(0))).toEqual({ label: 'Nudge', disabled: false, detail: null });
});

test('a nudge remains in cooldown for precisely 24 hours', () => {
  expect(requestNudgeButton({ count: 1, lastAt }, plus(2))).toEqual({
    label: 'Nudged, try again tomorrow', disabled: true, detail: 'Nudged 2h ago · 22h left',
  });
  expect(requestNudgeButton({ count: 1, lastAt }, plus(24))).toEqual({
    label: 'Nudge', disabled: false, detail: 'Nudged 1d ago',
  });
});

test('the third nudge disables the button permanently', () => {
  expect(requestNudgeButton({ count: 3, lastAt }, plus(24))).toEqual({
    label: 'Nudge limit reached', disabled: true, detail: 'Nudged 1d ago',
  });
});
