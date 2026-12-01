// Checks reuse of saved LinkedIn evidence from the assigned reviewer's screen.

import { supabase } from '@/lib/supabase';
import { getSavedLinkedInUrl } from '@/repo/missionsRepo';

jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn() } }));

const query = {
  select: jest.fn().mockReturnThis(),
  eq: jest.fn().mockReturnThis(),
  not: jest.fn().mockReturnThis(),
  order: jest.fn().mockReturnThis(),
  limit: jest.fn().mockReturnThis(),
  maybeSingle: jest.fn(),
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(supabase.from).mockReturnValue(query as unknown as ReturnType<typeof supabase.from>);
});

it('reuses the requester’s latest LinkedIn mission evidence', async () => {
  const url = 'https://www.linkedin.com/in/test-profile';
  query.maybeSingle.mockResolvedValue({ data: { url }, error: null });

  await expect(getSavedLinkedInUrl('requester')).resolves.toBe(url);
  expect(supabase.from).toHaveBeenCalledWith('evidence');
  expect(query.eq).toHaveBeenCalledWith('user_id', 'requester');
  expect(query.eq).toHaveBeenCalledWith('type', 'link');
  expect(query.eq).toHaveBeenCalledWith('user_missions.user_id', 'requester');
  expect(query.eq).toHaveBeenCalledWith('user_missions.template_key', 'S1_UPDATE_LINKEDIN');
  expect(query.order).toHaveBeenCalledWith('created_at', { ascending: false });
  expect(query.limit).toHaveBeenCalledWith(1);
});

it.each([null, { url: 'https://example.com' }])('returns no link for missing or invalid evidence (%j)', async (data) => {
  query.maybeSingle.mockResolvedValue({ data, error: null });
  await expect(getSavedLinkedInUrl('requester')).resolves.toBeNull();
});
