// Regression tests for replayed approval payouts at the database boundary.

import { supabase } from '@/lib/supabase';
import { insertXpEvent } from '@/repo/xpRepo';

jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn() } }));

type EventRow = { id?: string; user_id: string; user_mission_id: string | null; reason: string; amount: number };
const rows: EventRow[] = [];

beforeEach(() => {
  rows.length = 0;
  jest.mocked(supabase.from).mockImplementation(() => {
    const filters: Partial<Record<keyof EventRow, string>> = {};
    const query = {
      select: () => query,
      eq: (column: keyof EventRow, value: string) => {
        filters[column] = value;
        return query;
      },
      limit: () => query,
      maybeSingle: async () => ({ data: rows.find((row) => Object.entries(filters).every(
        ([column, value]) => row[column as keyof EventRow] === value,
      )) ?? null, error: null }),
      insert: async (row: EventRow) => {
        if (row.id && rows.some((existing) => existing.id === row.id)) return { error: { code: '23505' } };
        rows.push(row);
        return { error: null };
      },
    };
    return query as unknown as ReturnType<typeof supabase.from>;
  });
});

test('overlapping mission payouts credit the requester once', async () => {
  const pay = () => insertXpEvent('requester', 40, 'Completed: Mock interview', 'mission');
  const results = await Promise.all([pay(), pay()]);
  expect(rows).toHaveLength(1);
  expect(results.filter(Boolean)).toHaveLength(1);
});

test('an existing mission payout with a legacy event ID prevents another award', async () => {
  rows.push({ id: 'old-event', user_id: 'requester', user_mission_id: 'mission', reason: 'Completed: Mock interview', amount: 40 });
  await expect(insertXpEvent('requester', 40, 'Completed: Mock interview', 'mission')).resolves.toBe(false);
  expect(rows).toHaveLength(1);
});

test('review XP is paid once per request and other requests still earn XP', async () => {
  const pay = (requestId: string) => insertXpEvent('reviewer', 15, 'Reviewed a request', undefined, requestId);
  const results = await Promise.all([pay('request-a'), pay('request-a'), pay('request-b')]);
  expect(rows.map((row) => row.amount)).toEqual([15, 15]);
  expect(results.filter(Boolean)).toHaveLength(2);
});
