// Checks reuse of saved résumé evidence from the assigned reviewer's screen.

import { supabase } from '@/lib/supabase';
import { createRequest } from '@/repo/approvalsRepo';
import { getSavedResumeUrl, type UserMission } from '@/repo/missionsRepo';

jest.mock('@/repo/profilesRepo', () => ({
  listSquadMembers: async () => [{ id: 'requester', isBot: false }, { id: 'reviewer', isBot: false }],
}));
jest.mock('@/repo/xpRepo', () => ({ postActivityFeedItem: jest.fn().mockResolvedValue(undefined) }));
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

it('reuses the requester’s latest résumé mission evidence', async () => {
  const url = 'https://drive.google.com/file/d/test-resume/view';
  query.maybeSingle.mockResolvedValue({ data: { url }, error: null });

  await expect(getSavedResumeUrl('requester', 'squad')).resolves.toBe(url);
  expect(supabase.from).toHaveBeenCalledWith('evidence');
  expect(query.eq).toHaveBeenCalledWith('user_id', 'requester');
  expect(query.eq).toHaveBeenCalledWith('type', 'link');
  expect(query.eq).toHaveBeenCalledWith('user_missions.user_id', 'requester');
  expect(query.eq).toHaveBeenCalledWith('user_missions.squad_id', 'squad');
  expect(query.eq).toHaveBeenCalledWith('user_missions.template_key', 'S1_UPLOAD_RESUME');
  expect(query.order).toHaveBeenCalledWith('created_at', { ascending: false });
  expect(query.limit).toHaveBeenCalledWith(1);
});

it.each([null, { url: 'https://example.com' }])('returns no link for missing or invalid evidence (%j)', async (data) => {
  query.maybeSingle.mockResolvedValue({ data, error: null });
  await expect(getSavedResumeUrl('requester', 'squad')).resolves.toBeNull();
});

const feedbackMission = {
  id: 'feedback-mission',
  templateKey: 'S1_RESUME_FEEDBACK',
  title: 'Get résumé feedback',
} as UserMission;

it('attaches the saved link to the request that the reviewer opens', async () => {
  const url = 'https://drive.google.com/file/d/test-resume/view';
  query.maybeSingle.mockResolvedValue({ data: { url }, error: null });
  const insert = jest.fn((row) => ({
    select: () => ({
      single: async () => ({ data: { ...row, status: 'pending' }, error: null }),
    }),
  }));
  const reviews = {
    select: () => reviews,
    eq: () => reviews,
    order: async () => ({ data: [], error: null }),
    insert,
  };
  jest.mocked(supabase.from).mockImplementation((table) => (
    (table === 'evidence' ? query : reviews) as unknown as ReturnType<typeof supabase.from>
  ));

  const request = await createRequest(feedbackMission, 'requester', 'squad', null);

  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ attachment_url: url, reviewer_id: 'reviewer' }));
  expect(request.attachmentUrl).toBe(url);
});

it('requires an uploaded résumé before it creates a feedback request', async () => {
  query.maybeSingle.mockResolvedValue({ data: null, error: null });

  await expect(createRequest(feedbackMission, 'requester', 'squad', null))
    .rejects.toThrow('Add your résumé first.');
  expect(supabase.from).toHaveBeenCalledTimes(1);
  expect(supabase.from).toHaveBeenCalledWith('evidence');
});
