// Unit tests for src/game/engine.ts — docs/04 §8's T1–T9 test cases for the recommendation
// rules R1–R5 and their guard rails (no duplicates, 7-day cooldown, 3-mission cap), plus
// `refreshReasons`'s guard rail 4 behavior (reason lines stay current or freeze once).

import { recommend, refreshReasons, type ExistingMission } from '@/game/engine';
import type { UserStats } from '@/game/stats';

const NOW = new Date('2026-06-15T12:00:00');

function baseStats(overrides: Partial<UserStats> = {}): UserStats {
  return {
    totalApplications: 0,
    responses: 0,
    responseRate: 0,
    applicationsThisWeek: 0,
    interviews: 0,
    offers: 0,
    coffeeChats: 0,
    currentStage: 1,
    weeklyHours: 10,
    targetRole: 'Data Analyst',
    daysToTarget: 60,
    ...overrides,
  };
}

function keys(recommendations: ReturnType<typeof recommend>): string[] {
  return [...recommendations.map((recommendation) => recommendation.templateKey)].sort();
}

describe('recommend', () => {
  it('T1 — a brand-new Stage 1 user with no activity gets no recommendations', () => {
    const stats = baseStats({ totalApplications: 0, coffeeChats: 0, currentStage: 1 });
    expect(recommend(stats, [], NOW)).toEqual([]);
  });

  it('T2 — R1 low response rate → rework résumé + get referrals', () => {
    const stats = baseStats({
      totalApplications: 18,
      responses: 1,
      responseRate: 1 / 18,
      coffeeChats: 4,
      currentStage: 3,
      applicationsThisWeek: 5,
      weeklyHours: 8,
    });
    const result = recommend(stats, [], NOW);
    expect(keys(result)).toEqual(['REC_GET_REFERRALS', 'REC_REWORK_RESUME'].sort());
    expect(result.every((recommendation) => recommendation.ruleId === 'R1')).toBe(true);
    expect(result[0].reason).toBe('Response rate 6% from 18 applications – below 10%.');
  });

  it('T3 — R1 + R3 fill the 3-mission cap, blocking R4 even though it also fires', () => {
    const stats = baseStats({
      totalApplications: 18,
      responses: 1,
      responseRate: 1 / 18,
      coffeeChats: 1,
      currentStage: 3,
      applicationsThisWeek: 1, // pace is 4 (weeklyHours 8), so R4 would also fire if there were room
      weeklyHours: 8,
    });
    const result = recommend(stats, [], NOW);
    expect(keys(result)).toEqual(['REC_GET_REFERRALS', 'REC_NETWORK_SPRINT', 'REC_REWORK_RESUME'].sort());
    expect(result).toHaveLength(3);
  });

  it('T4 — R2 interviews with no offer → practice behavioral + case', () => {
    const stats = baseStats({
      totalApplications: 12,
      responseRate: 0.25,
      coffeeChats: 5,
      currentStage: 4,
      applicationsThisWeek: 5,
      weeklyHours: 8,
      interviews: 3,
      offers: 0,
    });
    const result = recommend(stats, [], NOW);
    expect(keys(result)).toEqual(['REC_PRACTICE_BEHAVIORAL', 'REC_PRACTICE_CASE'].sort());
  });

  it('T5 — R3 low networking → network sprint', () => {
    const stats = baseStats({ totalApplications: 5, coffeeChats: 0, currentStage: 2 });
    const result = recommend(stats, [], NOW);
    expect(keys(result)).toEqual(['REC_NETWORK_SPRINT']);
    expect(result[0].reason).toBe('Only 0 coffee chats logged – referrals come from conversations.');
  });

  it('T6 — R4 behind weekly pace → application push', () => {
    const stats = baseStats({
      currentStage: 3,
      weeklyHours: 8,
      applicationsThisWeek: 1,
      totalApplications: 8,
      coffeeChats: 3,
    });
    const result = recommend(stats, [], NOW);
    expect(keys(result)).toEqual(['REC_APPLICATION_PUSH']);
    expect(result[0].reason).toBe('1 applications this week; your pace is 4.');
  });

  it('T7 — R5 on track → stretch roles, only once R1–R4 all stay quiet', () => {
    const stats = baseStats({
      totalApplications: 20,
      responseRate: 0.15,
      coffeeChats: 4,
      currentStage: 3,
      applicationsThisWeek: 5,
      weeklyHours: 8,
    });
    const result = recommend(stats, [], NOW);
    expect(keys(result)).toEqual(['REC_STRETCH_ROLES']);
    expect(result[0].reason).toBe("You're on track at 15% response rate – aim higher.");
  });

  it('T8 — no duplicate: REC_REWORK_RESUME already available is skipped', () => {
    const stats = baseStats({
      totalApplications: 18,
      responseRate: 1 / 18,
      coffeeChats: 4,
      currentStage: 3,
      applicationsThisWeek: 5,
      weeklyHours: 8,
    });
    const existing: ExistingMission[] = [
      {
        id: 'm1',
        templateKey: 'REC_REWORK_RESUME',
        status: 'available',
        completedAt: null,
        reason: 'old reason',
        ruleId: 'R1',
      },
    ];
    const result = recommend(stats, existing, NOW);
    expect(keys(result)).toEqual(['REC_GET_REFERRALS']);
  });

  it('T9 — cooldown: REC_REWORK_RESUME completed 2 days ago is skipped', () => {
    const stats = baseStats({
      totalApplications: 18,
      responseRate: 1 / 18,
      coffeeChats: 4,
      currentStage: 3,
      applicationsThisWeek: 5,
      weeklyHours: 8,
    });
    const twoDaysAgo = new Date(NOW.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const existing: ExistingMission[] = [
      {
        id: 'm1',
        templateKey: 'REC_REWORK_RESUME',
        status: 'completed',
        completedAt: twoDaysAgo,
        reason: 'old reason',
        ruleId: 'R1',
      },
    ];
    const result = recommend(stats, existing, NOW);
    expect(keys(result)).toEqual(['REC_GET_REFERRALS']);
  });
});

describe('refreshReasons', () => {
  const R1_STATS: Partial<UserStats> = {
    totalApplications: 18,
    responses: 1,
    responseRate: 1 / 18,
    coffeeChats: 4,
    currentStage: 3,
    applicationsThisWeek: 5,
    weeklyHours: 8,
  };
  const R1_ON_TRACK_STATS: Partial<UserStats> = { ...R1_STATS, responseRate: 0.25 }; // ≥ 10%, R1 no longer fires
  const ORIGINAL_REASON = 'Response rate 6% from 18 applications – below 10%.';
  const FROZEN_REASON = 'Recommended Jun 1: Response rate was 6% from 18 applications, below 10%.';

  it('still fires: replaces the reason with the current numbers', () => {
    const stats = baseStats({ ...R1_STATS, totalApplications: 20, responseRate: 0.05 }); // still < 10%
    const existing: ExistingMission[] = [
      {
        id: 'm1',
        templateKey: 'REC_REWORK_RESUME',
        status: 'available',
        completedAt: null,
        reason: ORIGINAL_REASON,
        ruleId: 'R1',
      },
    ];
    expect(refreshReasons(stats, existing, NOW)).toEqual([
      { missionId: 'm1', reason: 'Response rate 5% from 20 applications – below 10%.' },
    ]);
  });

  it('no longer fires: freezes the reason once, in past tense with a short date', () => {
    const stats = baseStats(R1_ON_TRACK_STATS);
    const existing: ExistingMission[] = [
      {
        id: 'm1',
        templateKey: 'REC_REWORK_RESUME',
        status: 'available',
        completedAt: null,
        reason: ORIGINAL_REASON,
        ruleId: 'R1',
      },
    ];
    const updates = refreshReasons(stats, existing, NOW);
    expect(updates).toEqual([
      { missionId: 'm1', reason: 'Recommended Jun 15: Response rate was 6% from 18 applications, below 10%.' },
    ]);

    // Running it again on the now-frozen reason makes no further change (the freeze date
    // doesn't keep moving).
    const alreadyFrozen: ExistingMission[] = [{ ...existing[0], reason: updates[0].reason! }];
    expect(refreshReasons(stats, alreadyFrozen, NOW)).toEqual([]);
  });

  it('un-freezes once the rule fires again, after having frozen when it stopped firing', () => {
    const live: ExistingMission[] = [
      {
        id: 'm1',
        templateKey: 'REC_REWORK_RESUME',
        status: 'available',
        completedAt: null,
        reason: ORIGINAL_REASON,
        ruleId: 'R1',
      },
    ];

    // Step 1: the rate improves, so R1 stops firing -> freeze.
    const freezeUpdates = refreshReasons(baseStats(R1_ON_TRACK_STATS), live, NOW);
    expect(freezeUpdates).toHaveLength(1);
    const frozenReason = freezeUpdates[0].reason!;
    expect(frozenReason.startsWith('Recommended ')).toBe(true);

    // Step 2: the rate drops back below 10%, so R1 fires again -> the frozen reason is
    // replaced with a live one ("only once" applies to writing the freeze, not recovering
    // from it), not left frozen forever.
    const frozenMissions: ExistingMission[] = [{ ...live[0], reason: frozenReason }];
    expect(refreshReasons(baseStats(R1_STATS), frozenMissions, NOW)).toEqual([
      { missionId: 'm1', reason: ORIGINAL_REASON },
    ]);
  });

  it('leaves completed recommended missions alone', () => {
    const stats = baseStats({ totalApplications: 0, coffeeChats: 0, currentStage: 1 });
    const existing: ExistingMission[] = [
      {
        id: 'm1',
        templateKey: 'REC_REWORK_RESUME',
        status: 'completed',
        completedAt: NOW.toISOString(),
        reason: ORIGINAL_REASON,
        ruleId: 'R1',
      },
    ];
    expect(refreshReasons(stats, existing, NOW)).toEqual([]);
  });

  describe('missing rule_id (missions saved before that column existed)', () => {
    it('derives the rule from template_key and backfills it, alongside a live reason update', () => {
      const stats = baseStats(R1_STATS); // R1 fires
      const existing: ExistingMission[] = [
        // Stale reason -> both a live update and a rule_id backfill.
        {
          id: 'm1',
          templateKey: 'REC_REWORK_RESUME',
          status: 'available',
          completedAt: null,
          reason: 'Response rate 20% from 10 applications – below 10%.',
          ruleId: null,
        },
        // Reason already matches the live one -> rule_id backfill only.
        {
          id: 'm2',
          templateKey: 'REC_GET_REFERRALS',
          status: 'available',
          completedAt: null,
          reason: ORIGINAL_REASON,
          ruleId: null,
        },
      ];
      expect(refreshReasons(stats, existing, NOW)).toEqual([
        { missionId: 'm1', reason: ORIGINAL_REASON, ruleId: 'R1' },
        { missionId: 'm2', ruleId: 'R1' },
      ]);
    });

    it('backfills rule_id for an already-frozen mission without touching its frozen reason', () => {
      const stats = baseStats(R1_ON_TRACK_STATS); // R1 no longer fires
      const existing: ExistingMission[] = [
        {
          id: 'm1',
          templateKey: 'REC_REWORK_RESUME',
          status: 'available',
          completedAt: null,
          reason: FROZEN_REASON,
          ruleId: null,
        },
      ];
      expect(refreshReasons(stats, existing, NOW)).toEqual([{ missionId: 'm1', ruleId: 'R1' }]);
    });

    it('is a no-op for a completed mission even with a missing rule_id', () => {
      const stats = baseStats({ totalApplications: 0, coffeeChats: 0, currentStage: 1 });
      const existing: ExistingMission[] = [
        {
          id: 'm1',
          templateKey: 'REC_REWORK_RESUME',
          status: 'completed',
          completedAt: NOW.toISOString(),
          reason: ORIGINAL_REASON,
          ruleId: null,
        },
      ];
      expect(refreshReasons(stats, existing, NOW)).toEqual([]);
    });
  });
});
