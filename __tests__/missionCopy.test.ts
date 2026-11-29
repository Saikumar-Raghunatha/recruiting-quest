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

test('retains the AI title while giving role-specific advice for an interview mission', () => {
  const copy = getMissionCopy({ ...resumeMission, templateKey: 'S4_MOCK_INTERVIEW' }, true, 'Data Scientist');
  expect(copy.title).toBe('✨ Résumé refresh');
  expect(copy.tip).toMatch(/model/);
  expect(copy.tip).not.toContain('Tableau');
});

test('uses the saved AI tip for a general networking mission when AI is enabled', () => {
  const copy = getMissionCopy({
    ...resumeMission,
    templateKey: 'REC_NETWORK_SPRINT',
    aiTip: 'Ask an alum for a 15-minute chat about their hiring process.',
  }, true, 'Product Analyst');
  expect(copy.tip).toBe('✨ Ask an alum for a 15-minute chat about their hiring process.');
});
