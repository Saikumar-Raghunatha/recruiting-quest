// Checks that the repository sends the membership when claiming a mission award.

import { supabase } from '@/lib/supabase';
import { awardMissionXp } from '@/repo/xpRepo';

jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));

test('claims mission XP only through the requested squad', async () => {
  jest.mocked(supabase.rpc).mockResolvedValue({ data: 40, error: null } as never);
  await expect(awardMissionXp('mission', 'squad')).resolves.toBe(40);
  expect(supabase.rpc).toHaveBeenCalledWith('award_mission_xp', { mission: 'mission', target_squad: 'squad' });
});
