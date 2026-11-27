// Reviewer assignment (docs/05 §6.1): the app picks the reviewer, never the requester. Pure
// logic only — no Supabase, no React (docs/07 §3); the repo layer (approvalsRepo) supplies
// the squad's members and this requester's confirmation_request history.

export type ReviewerCandidate = { id: string; isBot: boolean };

/** Enough of one past confirmation_request to apply the rotation rule below. */
export type ReviewHistoryEntry = {
  requesterId: string;
  reviewerId: string;
  createdAt: string;
  status: 'pending' | 'approved' | 'rejected';
};

/** Squad members eligible to review `requesterId`'s next request: not them, not a bot. */
export function eligibleReviewers(requesterId: string, members: ReviewerCandidate[]): ReviewerCandidate[] {
  return members.filter((member) => member.id !== requesterId && !member.isBot);
}

function countBy<T>(items: T[], key: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const k = key(item);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return counts;
}

/**
 * Picks who reviews `requesterId`'s next request (docs/05 §6.1):
 * - 0 eligible -> null (the caller shows "Invite a squadmate first").
 * - 1 eligible -> them (the real two-phone demo case — rotation never actually kicks in).
 * - 2+ eligible -> remove whoever reviewed this requester's immediately previous request
 *   (no back-to-back reviews of the same person), then prefer fewest pending reviews right
 *   now, then fewest total reviews of this requester, then random.
 *
 * `random` defaults to Math.random and is only ever consulted to break a full tie — tests
 * pass a fixed function to make that last step deterministic.
 */
export function pickReviewer(
  requesterId: string,
  members: ReviewerCandidate[],
  history: ReviewHistoryEntry[],
  random: () => number = Math.random,
): string | null {
  const eligible = eligibleReviewers(requesterId, members);
  if (eligible.length === 0) return null;
  if (eligible.length === 1) return eligible[0].id;

  const requesterHistory = history
    .filter((entry) => entry.requesterId === requesterId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const lastReviewerId = requesterHistory[0]?.reviewerId;

  let pool = eligible.filter((candidate) => candidate.id !== lastReviewerId);
  if (pool.length === 0) pool = eligible; // the exclusion can never empty the pool in practice (eligible.length >= 2), but stay safe.

  const pendingCounts = countBy(
    history.filter((entry) => entry.status === 'pending'),
    (entry) => entry.reviewerId,
  );
  const fewestPending = Math.min(...pool.map((candidate) => pendingCounts.get(candidate.id) ?? 0));
  let tied = pool.filter((candidate) => (pendingCounts.get(candidate.id) ?? 0) === fewestPending);

  if (tied.length > 1) {
    const requesterReviewCounts = countBy(requesterHistory, (entry) => entry.reviewerId);
    const fewestReviewsOfRequester = Math.min(
      ...tied.map((candidate) => requesterReviewCounts.get(candidate.id) ?? 0),
    );
    tied = tied.filter((candidate) => (requesterReviewCounts.get(candidate.id) ?? 0) === fewestReviewsOfRequester);
  }

  if (tied.length === 1) return tied[0].id;
  return tied[Math.floor(random() * tied.length)].id;
}
