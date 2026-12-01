// Verifies coffee chat field persistence and the friendly duplicate error.
import { emptyCoffeeChat } from '@/game/coffeeChat';
import { supabase } from '@/lib/supabase';
import { createCoffeeChat, DuplicateCoffeeChatError, getCoffeeChat, updateCoffeeChat } from '@/repo/logsRepo';

jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn() } }));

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
    eq: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    single: jest.fn().mockResolvedValue(result),
    maybeSingle: jest.fn().mockResolvedValue(result),
  };
  (supabase.from as jest.Mock).mockReturnValue(query);
  return query;
}

test('writes and reads every optional detail on creation', async () => {
  const query = mockQuery({ data: row, error: null });
  await expect(createCoffeeChat('account', input)).resolves.toMatchObject({
    id: 'chat', personName: 'Emma Liu', company: 'Dell', role: 'Product Lead',
    howWeMet: 'referral', followUpDate: '2026-12-02', thankYouSent: true,
  });
  expect(query.insert).toHaveBeenCalledWith({ user_id: 'account', ...columns });
});

test('persists clearing optional details on an existing chat', async () => {
  const cleared = { role_title: null, how_we_met: null, notes: null, follow_up_date: null, thank_you_sent: false };
  const query = mockQuery({ data: { ...row, ...cleared }, error: null });
  await expect(updateCoffeeChat('chat', {
    ...input, role: '', notes: '', howWeMet: null, followUpDate: null, thankYouSent: false,
  })).resolves.toMatchObject({ role: null, notes: null, howWeMet: null, followUpDate: null, thankYouSent: false });
  expect(query.update).toHaveBeenCalledWith({ ...columns, ...cleared });
  expect(query.eq).toHaveBeenCalledWith('id', 'chat');
});

test('loads an older chat without optional details', async () => {
  mockQuery({ data: { id: 'chat', user_id: 'account', company: 'Dell', person_name: 'Emma Liu',
    chat_date: '2026-11-28', notes: null, created_at: row.created_at }, error: null });
  await expect(getCoffeeChat('chat')).resolves.toMatchObject({
    role: null, howWeMet: null, followUpDate: null, thankYouSent: false,
  });
});

test('surfaces duplicate writes on both add and edit', async () => {
  mockQuery({ data: null, error: { code: '23505', message: 'COFFEE_CHAT_DUPLICATE' } });
  await expect(createCoffeeChat('account', input)).rejects.toThrow(DuplicateCoffeeChatError);
  await expect(updateCoffeeChat('chat', input)).rejects.toThrow(DuplicateCoffeeChatError);
});
