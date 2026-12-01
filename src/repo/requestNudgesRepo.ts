// Reads private nudge state and invokes the server’s send, read, and push registration functions.

import type { RequestNudgeState } from '@/game/requestNudges';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError } from '@/utils/userFacingError';

type NudgeStateRow = { request_id: string; nudge_count: number; last_at: string };
type NudgeNoticeRow = { id: string; request_id: string; message: string };

export type RequestNudgeNotice = { id: string; requestId: string; message: string };

async function readNudgePages<Row>(
  page: (first: number, last: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>,
): Promise<Row[]> {
  const pageSize = 500;
  const rows: Row[] = [];
  for (let first = 0; ; first += pageSize) {
    const { data, error } = await page(first, first + pageSize - 1);
    if (error) {
      logSupabaseError('requestNudgesRepo.listRequestNudges', error);
      throw new UserFacingError('Could not load request nudges. Pull down to try again.');
    }
    rows.push(...(data as Row[] ?? []));
    if (!data || data.length < pageSize) return rows;
  }
}

export async function listRequestNudges(squadId: string) {
  const [states, notices] = await Promise.all([
    readNudgePages<NudgeStateRow>((first, last) =>
      supabase.from('request_nudge_state').select('request_id,nudge_count,last_at').eq('squad_id', squadId)
        .order('request_id').range(first, last)),
    readNudgePages<NudgeNoticeRow>((first, last) =>
      supabase.from('request_nudge_notices').select('id,request_id,message').eq('squad_id', squadId)
        .is('seen_at', null).order('sent_at', { ascending: false }).order('request_id').range(first, last)),
  ]);

  return {
    states: Object.fromEntries(states.map(({ request_id, nudge_count, last_at }) =>
      [request_id, { count: nudge_count, lastAt: last_at }])) as Record<string, RequestNudgeState>,
    notices: notices.map(({ id, request_id, message }): RequestNudgeNotice => ({ id, requestId: request_id, message })),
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
