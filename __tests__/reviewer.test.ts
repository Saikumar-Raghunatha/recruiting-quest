// Unit tests for src/game/reviewer.ts (docs/05 §9: "1 eligible -> them; 3 eligible ->
// excludes the last reviewer of this requester; bots never picked").

import { pickReviewer, type ReviewHistoryEntry, type ReviewerCandidate } from '@/game/reviewer';

const REQUESTER = 'requester';

describe('pickReviewer', () => {
  it('returns null when no squadmate is eligible (requester is the only member)', () => {
    const members: ReviewerCandidate[] = [{ id: REQUESTER, isBot: false }];
    expect(pickReviewer(REQUESTER, members, [])).toBeNull();
  });

  it('returns null when every other member is a bot', () => {
    const members: ReviewerCandidate[] = [
      { id: REQUESTER, isBot: false },
      { id: 'bot1', isBot: true },
      { id: 'bot2', isBot: true },
    ];
    expect(pickReviewer(REQUESTER, members, [])).toBeNull();
  });

  it('assigns the one eligible squadmate (the real two-phone demo case)', () => {
    const members: ReviewerCandidate[] = [
      { id: REQUESTER, isBot: false },
      { id: 'priya', isBot: false },
    ];
    expect(pickReviewer(REQUESTER, members, [])).toBe('priya');
  });

  it('never picks a bot, even with a human also eligible', () => {
    const members: ReviewerCandidate[] = [
      { id: REQUESTER, isBot: false },
      { id: 'priya', isBot: false },
      { id: 'bot1', isBot: true },
    ];
    expect(pickReviewer(REQUESTER, members, [])).toBe('priya');
  });

  it('with 3+ eligible, excludes whoever reviewed this requester last time', () => {
    const members: ReviewerCandidate[] = [
      { id: REQUESTER, isBot: false },
      { id: 'priya', isBot: false },
      { id: 'jordan', isBot: false },
      { id: 'sam', isBot: false },
    ];
    const history: ReviewHistoryEntry[] = [
      { requesterId: REQUESTER, reviewerId: 'priya', createdAt: '2026-01-01T00:00:00Z', status: 'approved' },
    ];
    const result = pickReviewer(REQUESTER, members, history, () => 0);
    expect(result).not.toBe('priya');
    expect(['jordan', 'sam']).toContain(result);
  });

  it('prefers whoever has the fewest pending reviews right now', () => {
    const members: ReviewerCandidate[] = [
      { id: REQUESTER, isBot: false },
      { id: 'priya', isBot: false },
      { id: 'jordan', isBot: false },
    ];
    const history: ReviewHistoryEntry[] = [
      { requesterId: 'other1', reviewerId: 'priya', createdAt: '2026-01-01T00:00:00Z', status: 'pending' },
      { requesterId: 'other2', reviewerId: 'priya', createdAt: '2026-01-02T00:00:00Z', status: 'pending' },
    ];
    expect(pickReviewer(REQUESTER, members, history)).toBe('jordan');
  });

  it('breaks a pending-count tie by fewest total reviews of this requester', () => {
    const members: ReviewerCandidate[] = [
      { id: REQUESTER, isBot: false },
      { id: 'priya', isBot: false },
      { id: 'jordan', isBot: false },
      { id: 'sam', isBot: false },
    ];
    const history: ReviewHistoryEntry[] = [
      { requesterId: REQUESTER, reviewerId: 'priya', createdAt: '2026-01-01T00:00:00Z', status: 'approved' },
      { requesterId: REQUESTER, reviewerId: 'priya', createdAt: '2026-01-02T00:00:00Z', status: 'approved' },
      { requesterId: REQUESTER, reviewerId: 'jordan', createdAt: '2026-01-03T00:00:00Z', status: 'approved' },
      // sam reviewed this requester most recently -> excluded by the "no back-to-back" rule,
      // leaving priya (2 reviews of this requester) and jordan (1) tied on pending count (0) —
      // jordan wins the total-reviews tiebreak.
      { requesterId: REQUESTER, reviewerId: 'sam', createdAt: '2026-01-04T00:00:00Z', status: 'approved' },
    ];
    expect(pickReviewer(REQUESTER, members, history)).toBe('jordan');
  });
});
