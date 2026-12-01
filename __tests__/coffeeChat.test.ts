// Covers coffee chat input, draft recovery, and local-day mission eligibility.
import { emptyCoffeeChat, parseCoffeeChatDraft, validateCoffeeChat } from '@/game/coffeeChat';
import { getLogProgress } from '@/game/missionProgress';

const today = new Date(2026, 10, 30, 23, 30);
const blank = emptyCoffeeChat(today);
const filled = { ...blank, personName: '  Emma Liu ', company: ' Dell ' };

test('requires meaningful name and company and blocks future dates', () => {
  expect(validateCoffeeChat({ ...blank, personName: '  ', chatDate: '2026-12-01' }, today)).toEqual({
    personName: "Enter the person's name.",
    company: 'Enter a company.',
    chatDate: 'Choose today or an earlier date.',
  });
  expect(validateCoffeeChat({ ...filled, followUpDate: '2026-12-02' }, today)).toEqual({});
  expect(validateCoffeeChat({ ...filled, chatDate: '2026-11-29' }, today)).toEqual({});
});

test('round-trips an unfinished draft including all optional fields', () => {
  const draft = {
    ...blank, role: 'Product Lead', howWeMet: 'event' as const,
    notes: 'Send the article', remindAt: '2026-12-02T15:00:00.000Z', followUpDate: '2026-12-02', thankYouSent: true,
  };
  expect(parseCoffeeChatDraft(JSON.stringify(draft))).toEqual(draft);
});

test.each([null, 'invalid JSON', '{}', JSON.stringify({ ...filled, howWeMet: 'other' }),
  JSON.stringify({ ...filled, chatDate: '2026-11-31' })])('discards malformed draft %s', (raw) => {
  expect(parseCoffeeChatDraft(raw)).toBeNull();
});

test('mission progress excludes legacy future chats and respects the recommendation cutoff', () => {
  const mission = {
    templateKey: 'REC_NETWORK_SPRINT', source: 'recommended' as const,
    targetCount: 2, createdAt: '2026-11-28T12:00:00Z',
  };
  const entries = [
    { createdAt: '2026-11-27T12:00:00Z', chatDate: '2026-11-27' },
    { createdAt: '2026-11-28T12:00:00Z', chatDate: '2026-11-30' },
    { createdAt: '2026-11-29T12:00:00Z', chatDate: '2026-12-01' },
  ];
  expect(getLogProgress(mission, entries, today)).toMatchObject({ count: 1, reachedTarget: false });
  expect(getLogProgress({ ...mission, source: 'base' }, entries, today)).toMatchObject({ count: 2, reachedTarget: true });
});
