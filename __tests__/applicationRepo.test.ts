// Covers saved application details, older rows, and duplicate confirmation.
import { supabase } from '@/lib/supabase';
import { DuplicateApplicationError, getApplication, saveApplication, type ApplicationInput } from '@/repo/logsRepo';

jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn(), rpc: jest.fn() } }));

const legacyRow = {
  id: 'entry', user_id: 'owner', company: 'Acme', role: 'Engineer', status: 'applied',
  job_url: 'https://example.com/job', tailoring_note: 'Old note', applied_on: '2025-11-29',
  created_at: '2025-11-30T10:00:00Z', updated_at: '2025-11-30T10:00:00Z',
};
const input: ApplicationInput = {
  company: ' Acme ', role: ' Engineer ', status: 'interviewing',
  jobLink: 'https://example.com/job', appliedOn: '2025-11-29', source: 'linkedin',
  contact: ' Pat ', deadline: '2025-12-01', tailoringNote: ' Updated note ',
  followUpAt: '2099-11-30T14:00:00Z', followUpDone: true,
};

test('loads older rows with existing fields and safe defaults', async () => {
  const query = { select: jest.fn().mockReturnThis(), contains: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data: legacyRow, error: null }) };
  (supabase.from as jest.Mock).mockReturnValue(query);
  await expect(getApplication('entry', 'squad')).resolves.toMatchObject({
    jobLink: legacyRow.job_url, tailoringNote: 'Old note', contact: null,
    source: null, deadline: null, followUpAt: null, followUpDone: false,
  });
  expect(supabase.from).toHaveBeenCalledWith('my_applications');
});

test('sends trimmed details and returns the confirmed milestone XP and total', async () => {
  const details = { company: 'Acme', role: 'Engineer', job_url: input.jobLink,
    status: input.status, applied_on: input.appliedOn, source: input.source, contact: 'Pat',
    deadline: input.deadline, tailoring_note: 'Updated note', follow_up_at: input.followUpAt, follow_up_done: true };
  (supabase.rpc as jest.Mock).mockResolvedValue({ data: {
    application: { ...legacyRow, ...details }, milestone_xp: 40, total: 12, status_changed: true, counts_as_new: false,
  }, error: null });
  await expect(saveApplication('entry', input, true, 'squad', null)).resolves.toMatchObject({
    milestoneXp: 40, total: 12, statusChanged: true, countsAsNew: false,
    application: { contact: 'Pat', followUpAt: input.followUpAt, followUpDone: true },
  });
  expect(supabase.rpc).toHaveBeenCalledWith('save_my_application', {
    entry_id: 'entry', details, allow_duplicate: true, selected_squad: 'squad', tagged_squads: null, local_timezone: expect.any(String),
  });
});

test('reports a duplicate so the caller can ask for confirmation', async () => {
  (supabase.rpc as jest.Mock).mockResolvedValue({ error: { code: '23505', message: 'DUPLICATE_APPLICATION' } });
  await expect(saveApplication(null, input, false, 'squad', ['squad'])).rejects.toBeInstanceOf(DuplicateApplicationError);
});
