// Unit tests for src/game/raid.ts (docs/05 §9: reaching the target pays once).

import { hasAlreadyPaidRaid, raidProgress, raidReason } from '@/game/raid';

describe('raidProgress', () => {
  it('reaching the target of 40 marks the raid reached', () => {
    expect(raidProgress(40, 40).reached).toBe(true);
  });

  it('below the target is not reached', () => {
    expect(raidProgress(39, 40).reached).toBe(false);
  });
});

describe('raidReason + hasAlreadyPaidRaid', () => {
  it('is stable for any day in the same Monday-start week', () => {
    const monday = new Date(2026, 10, 23);
    const sunday = new Date(2026, 10, 29);
    expect(raidReason(monday)).toBe(raidReason(sunday));
  });

  it('changes from one week to the next', () => {
    const thisWeek = new Date(2026, 10, 23);
    const nextWeek = new Date(2026, 10, 30);
    expect(raidReason(thisWeek)).not.toBe(raidReason(nextWeek));
  });

  it('reaching 40 pays once; a 41st application the same week does not pay again', () => {
    const today = new Date(2026, 10, 25);
    // Before paying: no matching reason in the user's own xp_events yet.
    expect(hasAlreadyPaidRaid([], today)).toBe(false);
    expect(raidProgress(40, 40).reached).toBe(true);

    // After paying, the reason is now in the user's xp_events — logging a 41st
    // application doesn't change that, so a second check still says "already paid".
    const reasonsAfterPaying = [raidReason(today)];
    expect(raidProgress(41, 40).reached).toBe(true);
    expect(hasAlreadyPaidRaid(reasonsAfterPaying, today)).toBe(true);
  });
});
