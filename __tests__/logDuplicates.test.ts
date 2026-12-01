// Verifies duplicate identity, merge selection, and the save lock.
import { getLogProgress } from '@/game/missionProgress';
import { duplicateGroups, logDuplicateKey, keepMostComplete, mergeChatReminders, runWithSaveLock } from '@/game/logDuplicates';

test('matches normalized pairs across dates and keeps different companies and roles separate', () => {
  const first = { personName: ' Aleyiah ', company: 'Amex', chatDate: '2026-11-13' };
  const second = { personName: 'aleyiah', company: ' AMEX ', chatDate: '2026-11-20' };
  expect(duplicateGroups([first, second, { ...second, company: 'Other' }], logDuplicateKey)).toEqual([[first, second]]);
  expect(logDuplicateKey({ company: ' AMEX ', role: 'analyst' })).toBe(logDuplicateKey({ company: 'Amex', role: 'Analyst ' }));
  expect(logDuplicateKey({ company: 'Amex', role: 'Analyst' })).not.toBe(logDuplicateKey({ company: 'Amex', role: 'Engineer' }));
});

test('keeps the most complete entry and moves the earliest reminder to it', () => {
  expect(keepMostComplete([{ id: 'short', fields: [null, ''] }, { id: 'rich', fields: ['role', 'notes'] }]).id).toBe('rich');
  const reminders = [{ chatId: 'short', at: '2030-01-01' }, { chatId: 'rich', at: '2030-01-02' },
    { chatId: 'other', at: '2030-01-03' }];
  expect(mergeChatReminders(reminders, 'rich', ['short'])).toEqual([
    { chatId: 'other', at: '2030-01-03' }, { chatId: 'rich', at: '2030-01-01' },
  ]);
});

test('ignores a second save while the first is waiting for confirmation or a response', async () => {
  const lock = { current: false };
  let finish!: () => void;
  const write = jest.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
  const first = runWithSaveLock(lock, write);
  await runWithSaveLock(lock, write);
  expect(write).toHaveBeenCalledTimes(1);
  finish();
  await first;
  expect(lock.current).toBe(false);
});

test('counts each pair once and recognizes any nonblank tailoring note in the group', () => {
  const createdAt = '2026-11-20T00:00:00Z';
  const duplicateKey = logDuplicateKey({ company: 'Amex', role: 'Analyst' });
  const rows = [{ createdAt, duplicateKey, tailoringNote: ' ' }, { createdAt, duplicateKey, tailoringNote: 'A result' }];
  const appMission = { templateKey: 'S3_APPLICATIONS_10', source: 'base' as const, createdAt, targetCount: 10 };
  expect(getLogProgress(appMission, rows)).toEqual({ count: 1, tailored: 1, reachedTarget: false });
  expect(getLogProgress(appMission, rows.slice(1))).toEqual({ count: 1, tailored: 1, reachedTarget: false });

  const chatKey = logDuplicateKey({ personName: 'Aleyiah', company: 'Amex' });
  const chats = [{ createdAt, duplicateKey: chatKey, chatDate: '2026-11-13' },
    { createdAt, duplicateKey: chatKey, chatDate: '2026-11-20' }];
  const chatMission = { ...appMission, templateKey: 'S2_COFFEE_CHATS_3', targetCount: 3 };
  expect(getLogProgress(chatMission, chats, new Date(2026, 11, 1))).toEqual({ count: 1, tailored: null, reachedTarget: false });
});
