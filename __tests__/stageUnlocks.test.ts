// Covers sequential unlock gates, previously unlocked stages, and the player-facing copy.
import { logStagesToUnlock, stageUnlockRequirement, logMissionUnlockCopy, stageUnlockCelebration } from '@/game/stageUnlocks';
import { supabase } from '@/lib/supabase';
import { listMyApplications, listMyCoffeeChats, type Application, type CoffeeChat } from '@/repo/logsRepo';
import { reconcileLogStageUnlocks, type UserMission } from '@/repo/missionsRepo';
import { setCurrentStage } from '@/repo/profilesRepo';

jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn() } }));
jest.mock('@/repo/logsRepo', () => ({ listMyApplications: jest.fn(), listMyCoffeeChats: jest.fn() }));
jest.mock('@/repo/profilesRepo', () => ({ setCurrentStage: jest.fn() }));


function journey(network = 'available', apply = 'locked', interview = 'locked') {
  return [network, apply, interview].map((status, index) => ({ stage: index + 2, status, source: 'base' }));
}

test.each([
  [0, 0, []],
  [1, 0, []],
  [2, 0, [3]],
  [0, 1, []],
  [1, 1, []],
  [2, 1, [3, 4]],
])('evaluates %d saved chats and %d saved applications', (coffeeChats, applications, expected) => {
  expect(logStagesToUnlock(journey(), { coffeeChats, applications })).toEqual(expected);
});

test('keeps Foundation as the gate to Network and counts earlier logs when Network opens', () => {
  const entries = { coffeeChats: 2, applications: 1 };
  expect(logStagesToUnlock(journey('locked'), entries)).toEqual([]);
  expect(logStagesToUnlock(journey(), entries)).toEqual([3, 4]);
});

test('existing logs count without completing the coffee-chat or application missions', () => {
  expect(logStagesToUnlock(journey('available', 'available'), { coffeeChats: 0, applications: 1 })).toEqual([4]);
  expect(logStagesToUnlock(journey('available', 'available', 'completed'), { coffeeChats: 0, applications: 0 })).toEqual([]);
});

test('only base missions determine whether a preceding stage is open', () => {
  const missions = [...journey('locked'), { stage: 2, status: 'available', source: 'recommended' }];
  expect(logStagesToUnlock(missions, { coffeeChats: 2, applications: 1 })).toEqual([]);
});

test('explains required counts, progress, prerequisites, and partial loading', () => {
  expect(stageUnlockRequirement(3, journey(), { coffeeChats: 1, applications: 0 }))
    .toBe('Log 2 coffee chats to unlock (1 of 2)');
  expect(stageUnlockRequirement(3, journey(), { coffeeChats: 0, applications: 0 }))
    .toBe('Log 2 coffee chats to unlock (0 of 2)');
  expect(stageUnlockRequirement(4, journey(), { coffeeChats: 1, applications: 1 }))
    .toBe('Log 1 application to unlock (1 of 1). Unlock Stage 3 · Apply first.');
  expect(stageUnlockRequirement(4, journey('available', 'available'), { coffeeChats: 2, applications: 0 }))
    .toBe('Log 1 application to unlock (0 of 1)');
  expect(stageUnlockRequirement(3, journey('locked'), null))
    .toBe('Log 2 coffee chats to unlock. Unlock Stage 2 · Network first.');
  expect(stageUnlockRequirement(5, journey(), null))
    .toBe('Complete all Stage 4 · Interview missions to unlock.');
});

test('mission copy distinguishes unlocking from finishing the mission', () => {
  expect(logMissionUnlockCopy(2, journey()))
    .toBe('Log 2 coffee chats to unlock Stage 3 · Apply. You can finish this mission afterward.');
  expect(logMissionUnlockCopy(3, journey('available', 'available', 'available')))
    .toBe('Stage 4 · Interview is unlocked. You can still finish this mission for its XP.');
  expect(stageUnlockCelebration([3, 4])).toBe('Stage 3 · Apply and Stage 4 · Interview are open. Nice work!');
});

describe('persisting log stage unlocks', () => {
  const userId = 'stage-test-user';
  const update = {
    update: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    neq: jest.fn().mockReturnThis(),
    in: jest.fn().mockReturnThis(),
    select: jest.fn(),
  };
  const read = {
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    order: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(setCurrentStage).mockResolvedValue(true);
    jest.mocked(supabase.from).mockReset().mockReturnValueOnce(update as never).mockReturnValue(read as never);
    update.select.mockResolvedValue({ data: [{ stage: 3 }, { stage: 4 }], error: null });
    read.order.mockReset().mockReturnValueOnce(read).mockResolvedValue({
      data: [2, 3, 4].map((stage) => ({ stage, status: 'available', source: 'base' })),
      error: null,
    });
  });

  test('opens only locked base missions and reports the stages changed by this write', async () => {
    jest.mocked(listMyCoffeeChats).mockResolvedValue([{ personName: 'Ada', company: 'One' } as CoffeeChat, { personName: 'Bex', company: 'Two' } as CoffeeChat]);
    jest.mocked(listMyApplications).mockResolvedValue([{ company: 'One', role: 'Analyst' } as Application]);
    const result = await reconcileLogStageUnlocks(userId, 'squad', journey() as UserMission[]);
    expect(update.update).toHaveBeenCalledWith({ status: 'available' });
    expect(update.eq.mock.calls).toEqual([['user_id', userId], ['squad_id', 'squad'], ['source', 'base'], ['status', 'locked']]);
    expect(update.in).toHaveBeenCalledWith('stage', [3, 4]);
    expect(update.neq).toHaveBeenCalledWith('template_key', 'S4_REAL_INTERVIEW');
    expect(setCurrentStage).toHaveBeenCalledWith(userId, 'squad', 4);
    expect(result.unlocked).toEqual([3, 4]);
    expect(result.missions.map(({ status }) => status)).toEqual(['available', 'available', 'available']);
  });

  test('does not announce an unlock already persisted by another request', async () => {
    jest.mocked(listMyCoffeeChats).mockResolvedValue([{ personName: 'Ada', company: 'One' } as CoffeeChat, { personName: 'Bex', company: 'Two' } as CoffeeChat]);
    jest.mocked(listMyApplications).mockResolvedValue([{ company: 'One', role: 'Analyst' } as Application]);
    update.select.mockResolvedValue({ data: [], error: null });
    const result = await reconcileLogStageUnlocks(userId, 'squad', journey() as UserMission[]);
    expect(result.unlocked).toEqual([]);
    expect(result.missions.map(({ status }) => status)).toEqual(['available', 'available', 'available']);
  });

  test('does not announce a replay and does not rewrite mission statuses after deletion', async () => {
    jest.mocked(listMyCoffeeChats).mockResolvedValue([]);
    jest.mocked(listMyApplications).mockResolvedValue([]);
    const missions = journey('available', 'available', 'completed') as UserMission[];
    const result = await reconcileLogStageUnlocks(userId, 'squad', missions);
    expect(result.unlocked).toEqual([]);
    expect(result.missions).toBe(missions);
    expect(update.update).not.toHaveBeenCalled();
  });
});
