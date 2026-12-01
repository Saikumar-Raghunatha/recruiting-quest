// Reads private nudge state and invokes the server’s send, read, and push registration functions.

import type { RequestNudgeState } from '@/game/requestNudges';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError } from '@/utils/userFacingError';

type NudgeStateRow = { request_id: string; nudge_count: number; last_at: string };
type NudgeNoticeRow = { id: string; request_id: string; message: string };

export type RequestNudgeNotice = { id: string; requestId: string; message: string };

export async function listRequestNudges(squadId: string) {
  const [states, notices] = await Promise.all([
    supabase.from('request_nudge_state').select('request_id,nudge_count,last_at').eq('squad_id', squadId),
    supabase.from('request_nudge_notices').select('id,request_id,message').eq('squad_id', squadId)
      .is('seen_at', null).order('sent_at', { ascending: false }),
  ]);
  const error = states.error ?? notices.error;
  if (error) {
    logSupabaseError('requestNudgesRepo.listRequestNudges', error);
    throw new UserFacingError('Could not load request nudges. Pull down to try again.');
  }

  return {
    states: Object.fromEntries((states.data as NudgeStateRow[]).map(({ request_id, nudge_count, last_at }) =>
      [request_id, { count: nudge_count, lastAt: last_at }])) as Record<string, RequestNudgeState>,
    notices: (notices.data as NudgeNoticeRow[]).map(({ id, request_id, message }): RequestNudgeNotice =>
      ({ id, requestId: request_id, message })),
  };
}

export async function sendRequestNudge(requestId: string, squadId: string): Promise<RequestNudgeState> {
  const { data, error } = await supabase.rpc('send_request_nudge', { target_request: requestId, target_squad: squadId });
  if (!error) return data as RequestNudgeState;
  logSupabaseError('requestNudgesRepo.sendRequestNudge', error);
  if (error.message.includes('REQUEST_NUDGE_UNAVAILABLE')) {
    throw new UserFacingError('This request is no longer waiting for a nudge.');
  }
  throw new UserFacingError('Could not send the nudge. Check your connection and try again.');
}

export async function seeRequestNudge(noticeId: string) {
  const { error } = await supabase.rpc('see_request_nudge', { notice_id: noticeId });
  if (error) throw error;
}

export async function setRequestNudgeDevice(token: string, enabled: boolean) {
  const { error } = await supabase.rpc('set_request_nudge_device', { device_token: token, enabled });
  if (error) throw error;
}
