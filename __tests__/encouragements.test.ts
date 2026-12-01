// Unit tests for src/game/encouragements.ts (Nudge & Cheer: max 3 cheers / 1 nudge per
// sender-receiver per local day; a nudge also needs 2+ local days of receiver inactivity).

import { cheerDisabledReason, nudgeDisabledReason } from '@/game/encouragements';

const TODAY = new Date(2026, 0, 10); // 2026-01-10

describe('cheerDisabledReason', () => {
  it('allows the first 3 cheers to the same receiver today', () => {
    expect(cheerDisabledReason(0)).toBeNull();
    expect(cheerDisabledReason(1)).toBeNull();
    expect(cheerDisabledReason(2)).toBeNull();
  });

  it('blocks the 4th cheer to the same receiver today', () => {
    expect(cheerDisabledReason(3)).toBe('Already sent 3 cheers today');
    expect(cheerDisabledReason(5)).toBe('Already sent 3 cheers today');
  });
});

describe('nudgeDisabledReason', () => {
  it('blocks a nudge when the receiver was active today', () => {
    const reason = nudgeDisabledReason({
      receiverLastActiveDate: '2026-01-10', alreadyNudgedToday: false, today: TODAY,
    });
    expect(reason).toBe('Active today');
  });

  it('blocks a nudge when the receiver was active just yesterday (only 1 day inactive)', () => {
    const reason = nudgeDisabledReason({
      receiverLastActiveDate: '2026-01-09', alreadyNudgedToday: false, today: TODAY,
    });
    expect(reason).toBe('Active today');
  });

  it('allows a nudge once the receiver has been inactive exactly 2 local days', () => {
    const reason = nudgeDisabledReason({
      receiverLastActiveDate: '2026-01-08', alreadyNudgedToday: false, today: TODAY,
    });
    expect(reason).toBeNull();
  });

  it('allows a nudge for a receiver who has never earned any XP', () => {
    const reason = nudgeDisabledReason({
      receiverLastActiveDate: null, alreadyNudgedToday: false, today: TODAY,
    });
    expect(reason).toBeNull();
  });

  it('blocks a second nudge to the same receiver on the same local day, even if inactive', () => {
    const reason = nudgeDisabledReason({
      receiverLastActiveDate: '2026-01-01', alreadyNudgedToday: true, today: TODAY,
    });
    expect(reason).toBe('Already nudged today');
  });

  it('prefers the inactivity reason when both would block the nudge', () => {
    const reason = nudgeDisabledReason({
      receiverLastActiveDate: '2026-01-10', alreadyNudgedToday: true, today: TODAY,
    });
    expect(reason).toBe('Active today');
  });
});
