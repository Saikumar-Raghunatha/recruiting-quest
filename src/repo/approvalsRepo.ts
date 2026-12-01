// Every Supabase call for `confirmation_requests` lives here (docs/07 §3, docs/02 §4.5).

import { pickReviewer, type ReviewHistoryEntry, type ReviewerCandidate } from '@/game/reviewer';
import { supabase } from '@/lib/supabase';
import { getSavedResumeUrl, type UserMission } from '@/repo/missionsRepo';
import { listSquadMembers } from '@/repo/profilesRepo';
import { postActivityFeedItem, type ActivityFeedType } from '@/repo/xpRepo';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError } from '@/utils/userFacingError';

export type RequestStatus = 'pending' | 'approved' | 'rejected';

/** One row from `confirmation_requests` (docs/02 §4.5), converted to camelCase. */
export type ConfirmationRequest = {
  id: string;
  squadId: string;
  userMissionId: string;
  requesterId: string;
  reviewerId: string;
  attachmentUrl: string | null;
  status: RequestStatus;
  comment: string | null;
  createdAt: string;
  respondedAt: string | null;
};

type ConfirmationRequestRow = {
  id: string;
  squad_id: string;
  user_mission_id: string;
  requester_id: string;
  reviewer_id: string;
  attachment_url: string | null;
  status: RequestStatus;
  comment: string | null;
  created_at: string;
  responded_at: string | null;
};

function toConfirmationRequest(row: ConfirmationRequestRow): ConfirmationRequest {
  return {
    id: row.id,
    squadId: row.squad_id,
    userMissionId: row.user_mission_id,
    requesterId: row.requester_id,
    reviewerId: row.reviewer_id,
    attachmentUrl: row.attachment_url,
    status: row.status,
    comment: row.comment,
    createdAt: row.created_at,
    respondedAt: row.responded_at,
  };
}

/**
 * Every confirmation_request for `squadId`, newest first — SquadContext's live state (the
 * Squad tab's pending-reviews list, and what the ApprovalBanner diffs against), and the
 * history `createRequest` needs for the reviewer rotation rule (docs/05 §6.1).
 */
export async function listMySquadRequests(userId: string): Promise<ConfirmationRequest[]> {
  const pageSize = 500;
  const requests: ConfirmationRequest[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from('confirmation_requests').select('*')
      .or(`requester_id.eq.${userId},reviewer_id.eq.${userId}`)
      .order('created_at', { ascending: false }).order('id').range(offset, offset + pageSize - 1);
    if (error) {
      logSupabaseError('approvalsRepo.listMySquadRequests', error);
      throw new UserFacingError('Could not load your review requests. Try again.');
    }
    for (const row of data as ConfirmationRequestRow[]) requests.push(toConfirmationRequest(row));
    if (data.length < pageSize) return requests;
  }
}

export async function listForSquad(squadId: string): Promise<ConfirmationRequest[]> {
  const { data, error } = await supabase
    .from('confirmation_requests')
    .select('*')
    .eq('squad_id', squadId)
    .order('created_at', { ascending: false });

  if (error) {
    logSupabaseError('approvalsRepo.listForSquad', error);
    throw new UserFacingError('Could not load approval requests. Check your connection and try again.');
  }

  return (data as ConfirmationRequestRow[]).map(toConfirmationRequest);
}

/** One request by id — the Review modal's own load. */
export async function getRequest(requestId: string): Promise<ConfirmationRequest | null> {
  const { data, error } = await supabase.from('confirmation_requests').select('*').eq('id', requestId).maybeSingle();

  if (error) {
    logSupabaseError('approvalsRepo.getRequest', error);
    throw new UserFacingError('Could not load that request. Check your connection and try again.');
  }

  return data ? toConfirmationRequest(data as ConfirmationRequestRow) : null;
}

/**
 * Creates a confirmation_request for `mission`, assigning the reviewer per docs/05 §6.1
 * (game/reviewer.ts — never the requester, never a bot). Also flips the mission to
 * `pending_approval` and posts the "approval_requested" feed item. Throws a friendly error
 * if no squadmate can review — Mission detail already disables the button in that case
 * (eligibleReviewers), so this is the defensive, server-side version of the same check.
 */
export async function createRequest(
  mission: UserMission,
  requesterId: string,
  squadId: string,
  attachmentUrl: string | null,
): Promise<ConfirmationRequest> {
  const isResumeFeedback = mission.templateKey === 'S1_RESUME_FEEDBACK';
  const reviewUrl = isResumeFeedback ? await getSavedResumeUrl(requesterId, squadId) : attachmentUrl;
  if (isResumeFeedback && !reviewUrl) throw new UserFacingError('Add your résumé first.');

  const [members, allRequests] = await Promise.all([listSquadMembers(squadId), listForSquad(squadId)]);

  const candidates: ReviewerCandidate[] = members.map((member) => ({ id: member.id, isBot: member.isBot }));
  const history: ReviewHistoryEntry[] = allRequests
    .filter((request) => request.requesterId === requesterId)
    .map((request) => ({
      requesterId: request.requesterId,
      reviewerId: request.reviewerId,
      createdAt: request.createdAt,
      status: request.status,
    }));

  const reviewerId = pickReviewer(requesterId, candidates, history);
  if (!reviewerId) throw new UserFacingError('Invite a squadmate first.');

  const { data, error } = await supabase
    .from('confirmation_requests')
    .insert({
      squad_id: squadId,
      user_mission_id: mission.id,
      requester_id: requesterId,
      reviewer_id: reviewerId,
      attachment_url: reviewUrl,
    })
    .select('*')
    .single();

  if (error) {
    logSupabaseError('approvalsRepo.createRequest', error);
    throw new UserFacingError('Could not ask your squad to confirm. Check your connection and try again.');
  }

  const requesterName = members.find((member) => member.id === requesterId)?.displayName?.trim() || 'A squadmate';
  await postActivityFeedItem(
    squadId,
    requesterId,
    'approval_requested',
    `${requesterName} asked the squad to confirm ${mission.title} 🙏`,
  );

  return toConfirmationRequest(data as ConfirmationRequestRow);
}

/**
 * Records the reviewer's decision (docs/05 §6.2–6.3). Only the assigned reviewer can
 * succeed here: RLS (`confirmation_requests_update`) requires `reviewer_id = auth.uid()`
 * and `status = 'pending'`, and a database CHECK enforces the 10+ character comment. Posts
 * the "approved"/"rejected" feed item using display strings the caller (the Review modal)
 * already has loaded — no extra lookups needed here.
 */
export async function respond(
  requestId: string,
  decision: 'approved' | 'rejected',
  comment: string,
  context: { squadId: string; reviewerId: string; reviewerName: string; requesterName: string; missionTitle: string },
): Promise<ConfirmationRequest> {
  const { data, error } = await supabase
    .from('confirmation_requests')
    .update({ status: decision, comment, responded_at: new Date().toISOString() })
    .eq('id', requestId)
    .select('*')
    .single();

  if (error) {
    logSupabaseError('approvalsRepo.respond', error);
    throw new UserFacingError('Could not save your review. Check your connection and try again.');
  }

  const verb = decision === 'approved' ? 'approved' : 'rejected';
  const emoji = decision === 'approved' ? '✅' : '❌';
  await postActivityFeedItem(
    context.squadId,
    context.reviewerId,
    decision satisfies ActivityFeedType,
    `${context.reviewerName} ${verb} ${context.requesterName}'s ${context.missionTitle} ${emoji}`,
  );

  return toConfirmationRequest(data as ConfirmationRequestRow);
}

/** A reviewer can reuse proof only from the squad requested for that review. */
export async function getReviewResumeUrl(requestId: string, squadId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('review_resume_url', { request_id: requestId, target_squad: squadId });
  if (error) {
    logSupabaseError('approvalsRepo.getReviewResumeUrl', error);
    throw new UserFacingError('Could not load the saved résumé link.');
  }
  return typeof data === 'string' ? data : null;
}

/** Every request `userId` has reviewed, approved or rejected — the SQUAD_HELPER badge's
 * `reviewsCompleted` count (docs/05 §5). Not capped the way the +15 XP is (docs/05 §2). */
export async function countMyReviews(userId: string, squadId: string): Promise<number> {
  const { count, error } = await supabase
    .from('confirmation_requests')
    .select('id', { count: 'exact', head: true })
    .eq('reviewer_id', userId).eq('squad_id', squadId)
    .neq('status', 'pending');

  if (error) {
    logSupabaseError('approvalsRepo.countMyReviews', error);
    throw new UserFacingError('Could not check your reviews. Check your connection and try again.');
  }

  return count ?? 0;
}
