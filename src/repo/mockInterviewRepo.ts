// Sends interview briefs and reads or submits private mock feedback via Supabase.

import type { MockInterviewBrief, MockInterviewFeedback } from '@/game/mockInterview';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError } from '@/utils/userFacingError';

export type MockInterviewReview = {
  brief: MockInterviewBrief | null;
  feedback: MockInterviewFeedback | null;
};

export async function sendMockInterviewBrief(missionId: string, reviewerId: string, brief: MockInterviewBrief) {
  const { error } = await supabase.rpc('send_mock_interview_brief', {
    mission_id: missionId, squadmate_id: reviewerId, brief,
  });
  if (!error) return;
  logSupabaseError('mockInterviewRepo.sendMockInterviewBrief', error);
  if (error.message.includes('MOCK_SQUADMATE_UNAVAILABLE')) {
    throw new UserFacingError('That squadmate is no longer available. Choose another squadmate.');
  }
  if (error.message.includes('MOCK_MISSION_UNAVAILABLE')) {
    throw new UserFacingError('This mock interview can’t take a new brief right now.');
  }
  if (error.message.includes('INVALID_INTERVIEW_BRIEF')) {
    throw new UserFacingError('Check your brief, including the job link and short note.');
  }
  throw new UserFacingError('Could not send the brief. Check your connection and try again.');
}

export async function getMockInterviewReview(requestId: string): Promise<MockInterviewReview> {
  const { data, error } = await supabase.rpc('get_mock_interview_review', { request_id: requestId });
  if (!error) return data as MockInterviewReview;
  logSupabaseError('mockInterviewRepo.getMockInterviewReview', error);
  throw new UserFacingError('Could not load this mock interview. Check your connection and try again.');
}

export async function submitMockInterviewFeedback(requestId: string, feedback: MockInterviewFeedback) {
  const { error } = await supabase.rpc('submit_mock_interview_feedback', {
    request_id: requestId, feedback,
  });
  if (!error) return;
  logSupabaseError('mockInterviewRepo.submitMockInterviewFeedback', error);
  if (error.message.includes('MOCK_REQUEST_UNAVAILABLE')) {
    throw new UserFacingError('This mock interview is no longer waiting for feedback.');
  }
  if (error.message.includes('INVALID_MOCK_FEEDBACK')) {
    throw new UserFacingError('Enter a strongest answer, one improvement, and a score from 1 to 5.');
  }
  throw new UserFacingError('Could not send your feedback. Check your connection and try again.');
}
