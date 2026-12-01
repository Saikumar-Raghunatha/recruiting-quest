// Verifies coffee chat field persistence and the friendly duplicate error.
import { emptyCoffeeChat } from '@/game/coffeeChat';
import { supabase } from '@/lib/supabase';
import { getCoffeeChat, saveCoffeeChat } from '@/repo/logsRepo';

jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn(), rpc: jest.fn() } }));

const input = {
  ...emptyCoffeeChat(new Date(2026, 10, 28)),
  personName: ' Emma Liu ',
  company: ' Dell ',
  role: ' Product Lead ',
  howWeMet: 'referral' as const,
  notes: ' Send a thank-you ',
  followUpDate: '2026-12-02',
  thankYouSent: true,
};
const columns = {
  person_name: 'Emma Liu',
  company: 'Dell',
  role_title: 'Product Lead',
  how_we_met: 'referral',
  notes: 'Send a thank-you',
  chat_date: '2026-11-28',
  follow_up_date: '2026-12-02',
  thank_you_sent: true,
};
const row = { ...columns, id: 'chat', user_id: 'account', created_at: '2026-11-30T09:00:00Z' };

function mockQuery(result: { data: unknown; error: unknown }) {
  const query = {
    insert: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    contains: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    single: jest.fn().mockResolvedValue(result),
    maybeSingle: jest.fn().mockResolvedValue(result),
  };
  (supabase.from as jest.Mock).mockReturnValue(query);
  return query;
}

test('writes optional fields and reports whether the saved pair is new', async () => {
  jest.mocked(supabase.rpc).mockResolvedValue({ data: { coffee_chat: row, counts_as_new: true }, error: null } as never);
  await expect(saveCoffeeChat(null, input, false, 'squad', ['squad'])).resolves.toMatchObject({
    countsAsNew: true, coffeeChat: {
      id: 'chat', personName: 'Emma Liu', company: 'Dell', role: 'Product Lead',
      howWeMet: 'referral', followUpDate: '2026-12-02', thankYouSent: true,
    },
  });
  expect(supabase.rpc).toHaveBeenCalledWith('save_my_coffee_chat', {
    entry_id: null, details: columns, allow_duplicate: false, selected_squad: 'squad',
    tagged_squads: ['squad'], local_zone: expect.any(String),
  });
});

test('persists clearing optional details on an existing chat', async () => {
  const cleared = { role_title: null, how_we_met: null, notes: null, follow_up_date: null, thank_you_sent: false };
  jest.mocked(supabase.rpc).mockResolvedValue({ data: { coffee_chat: { ...row, ...cleared }, counts_as_new: false }, error: null } as never);
  await expect(saveCoffeeChat('chat', {
    ...input, role: '', notes: '', howWeMet: null, followUpDate: null, thankYouSent: false,
  }, false, 'squad', null)).resolves.toMatchObject({ coffeeChat: { role: null, howWeMet: null, followUpDate: null, thankYouSent: false } });
  expect(supabase.rpc).toHaveBeenCalledWith('save_my_coffee_chat', {
    entry_id: 'chat', details: { ...columns, ...cleared }, allow_duplicate: false, selected_squad: 'squad',
    tagged_squads: null, local_zone: expect.any(String),
  });
});

test('loads an older chat without optional details', async () => {
  mockQuery({ data: { id: 'chat', user_id: 'account', company: 'Dell', person_name: 'Emma Liu',
    chat_date: '2026-11-28', notes: null, created_at: row.created_at }, error: null });
  await expect(getCoffeeChat('chat', 'squad')).resolves.toMatchObject({
    role: null, howWeMet: null, followUpDate: null, thankYouSent: false,
  });
});

test('shows the matching date and saves a confirmed duplicate without new credit', async () => {
  jest.mocked(supabase.rpc).mockResolvedValueOnce({
    data: { duplicate: { person_name: 'Emma Liu', company: 'Dell', chat_date: '2026-11-13' } }, error: null,
  } as never).mockResolvedValueOnce({ data: { coffee_chat: row, counts_as_new: false }, error: null } as never);
  await expect(saveCoffeeChat(null, input, false, 'squad', ['squad'])).rejects.toMatchObject({
    message: "You've already logged a chat with Emma Liu at Dell on Nov 13. Add another?",
  });
  await expect(saveCoffeeChat(null, input, true, 'squad', ['squad', 'other-squad'])).resolves.toMatchObject({ countsAsNew: false });
  expect(supabase.rpc).toHaveBeenLastCalledWith('save_my_coffee_chat', {
    entry_id: null, details: columns, allow_duplicate: true, selected_squad: 'squad',
    tagged_squads: ['squad', 'other-squad'], local_zone: expect.any(String),
  });
});
