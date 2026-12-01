// Unit tests for src/game/leads.ts (Shared job leads): referral counting toward
// REC_GET_REFERRALS, lead input validation, and lead age visibility.

import { isLeadVisibleByAge, qualifyingReferralCount, referralMissionReached, validateLeadInput } from '@/game/leads';
import { referralXp } from '@/game/xp';

const MISSION_CREATED_AT = '2026-01-10T12:00:00.000Z';

describe('qualifyingReferralCount / referralMissionReached', () => {
  it('counts 0 referrals as not reached', () => {
    expect(qualifyingReferralCount(MISSION_CREATED_AT, [])).toBe(0);
    expect(referralMissionReached(MISSION_CREATED_AT, [])).toBe(false);
  });

  it('excludes referrals received before the mission was created', () => {
    const referrals = ['2026-01-09T00:00:00.000Z', '2026-01-11T00:00:00.000Z'];
    expect(qualifyingReferralCount(MISSION_CREATED_AT, referrals)).toBe(1);
    expect(referralMissionReached(MISSION_CREATED_AT, referrals)).toBe(false);
  });

  it('counts a referral received at exactly the mission\'s own creation time', () => {
    expect(qualifyingReferralCount(MISSION_CREATED_AT, [MISSION_CREATED_AT])).toBe(1);
  });

  it('reaches the mission once 2 qualifying referrals arrive', () => {
    const referrals = ['2026-01-11T00:00:00.000Z', '2026-01-12T00:00:00.000Z'];
    expect(qualifyingReferralCount(MISSION_CREATED_AT, referrals)).toBe(2);
    expect(referralMissionReached(MISSION_CREATED_AT, referrals)).toBe(true);
  });

  it('stays reached with more than 2 qualifying referrals', () => {
    const referrals = ['2026-01-11T00:00:00.000Z', '2026-01-12T00:00:00.000Z', '2026-01-13T00:00:00.000Z'];
    expect(qualifyingReferralCount(MISSION_CREATED_AT, referrals)).toBe(3);
    expect(referralMissionReached(MISSION_CREATED_AT, referrals)).toBe(true);
  });
});

describe('validateLeadInput', () => {
  const base = { company: 'Dell', role: 'Data Analyst Intern', jobUrl: null, note: null, canRefer: false };

  it('accepts the minimal valid input', () => {
    expect(validateLeadInput(base)).toEqual({ ok: true });
  });

  it('accepts a full valid input', () => {
    expect(validateLeadInput({
      ...base, jobUrl: 'https://jobs.dell.com/123', note: 'Ping me if interested', canRefer: true,
    })).toEqual({ ok: true });
  });

  it('requires a company', () => {
    expect(validateLeadInput({ ...base, company: '  ' })).toEqual({ ok: false, message: 'Add the company.' });
  });

  it('requires a role', () => {
    expect(validateLeadInput({ ...base, role: '' })).toEqual({ ok: false, message: 'Add the role.' });
  });

  it('rejects a non-https job link', () => {
    expect(validateLeadInput({ ...base, jobUrl: 'http://jobs.dell.com/123' }))
      .toEqual({ ok: false, message: 'The job link must start with https://.' });
  });

  it('rejects a note over 200 characters', () => {
    expect(validateLeadInput({ ...base, note: 'x'.repeat(201) }))
      .toEqual({ ok: false, message: 'Keep the note to 200 characters or fewer.' });
  });

  it('accepts a note at exactly 200 characters', () => {
    expect(validateLeadInput({ ...base, note: 'x'.repeat(200) })).toEqual({ ok: true });
  });
});

describe('isLeadVisibleByAge', () => {
  const now = new Date('2026-02-01T00:00:00.000Z');

  it('shows a lead posted today', () => {
    expect(isLeadVisibleByAge('2026-02-01T00:00:00.000Z', now)).toBe(true);
  });

  it('shows a lead at exactly 30 days old', () => {
    expect(isLeadVisibleByAge('2026-01-02T00:00:00.000Z', now)).toBe(true);
  });

  it('hides a lead older than 30 days', () => {
    expect(isLeadVisibleByAge('2026-01-01T00:00:00.000Z', now)).toBe(false);
  });
});

describe('referralXp (daily cap, mirrors mark_referral()\'s SQL rule)', () => {
  it('pays 15 XP for each of the first 3 referrals marked today', () => {
    expect(referralXp(0)).toBe(15);
    expect(referralXp(1)).toBe(15);
    expect(referralXp(2)).toBe(15);
  });

  it('pays 0 once 3 have already been rewarded today, idempotently (same input, same output)', () => {
    expect(referralXp(3)).toBe(0);
    expect(referralXp(3)).toBe(0);
    expect(referralXp(10)).toBe(0);
  });
});
