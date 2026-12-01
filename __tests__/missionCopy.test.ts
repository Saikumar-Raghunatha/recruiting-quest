// Checks that role-specific tips follow onboarding and general AI tips still work.

import { getMissionCopy } from '@/game/missionCopy';

const resumeMission = {
  templateKey: 'REC_REWORK_RESUME',
  title: 'Rework your résumé',
  aiTitle: 'Résumé refresh',
  aiTip: 'Always highlight SQL and Tableau.',
};

test.each([
  ['Data Analyst', /dashboard/],
  ['Data Scientist', /model/],
  ['Product Analyst', /product experiment/],
  ['Other', /job description/],
  [null, /job description/],
])('chooses résumé advice for the selected role %s', (role, example) => {
  const copy = getMissionCopy(resumeMission, false, role);
  expect(copy.title).toBe(resumeMission.title);
  expect(copy.tip).toMatch(example);
});

test.each([true, false])('uses the interview-specific copy with AI enabled = %s', (aiEnabled) => {
  expect(getMissionCopy({ ...resumeMission, templateKey: 'S4_MOCK_INTERVIEW' }, aiEnabled, 'Data Scientist')).toEqual({
    title: 'Mock Interview Quest',
    tip: 'Send your squadmate the role and a link so they can ask questions that actually fit it.',
  });
  expect(getMissionCopy({ ...resumeMission, templateKey: 'S4_REAL_INTERVIEW' }, aiEnabled, 'Data Scientist').tip)
    .toBe("Write down the questions while they're fresh.");
});

test('uses the saved AI tip for a general networking mission when AI is enabled', () => {
  const copy = getMissionCopy({
    ...resumeMission,
    templateKey: 'REC_NETWORK_SPRINT',
    aiTip: 'Ask an alum for a 15-minute chat about their hiring process.',
  }, true, 'Product Analyst');
  expect(copy.tip).toBe('✨ Ask an alum for a 15-minute chat about their hiring process.');
});

test.each([true, false])('shows the exact coffee chat tip with AI enabled = %s', (aiEnabled) => {
  const mission = {
    templateKey: 'S2_COFFEE_CHATS_3',
    title: 'Log 3 coffee chats',
    aiTitle: 'Unlock 3 Insider Data Chats',
    aiTip: 'Ask an alum questions about data.',
  };
  const copy = getMissionCopy(mission, aiEnabled, 'Data Analyst');
  expect(copy.tip).toBe("After each chat, jot down one thing they said that stuck with you. You'll want it for your follow-up note, and it makes your next ask feel personal.");
  expect(copy.title).toBe(aiEnabled ? '✨ Unlock 3 Insider Data Chats' : mission.title);
});

test.each([true, false])('uses the fixed application title and tip with AI enabled = %s', (aiEnabled) => {
  const mission = {
    templateKey: 'S3_APPLICATIONS_10',
    title: 'Log 10 applications',
    aiTitle: 'Data Quest: Launch 10 Applications',
    aiTip: 'Open with the dashboard you built.',
  };
  const expected = {
    title: 'Launch 10 Applications',
    tip: 'Tailor one résumé bullet to each posting. Mirror one keyword from the job description and lead with your strongest relevant result.',
  };
  expect(getMissionCopy(mission, aiEnabled, 'Data Analyst')).toEqual(expected);
  expect(getMissionCopy(mission, aiEnabled, null)).toEqual(expected);
});
