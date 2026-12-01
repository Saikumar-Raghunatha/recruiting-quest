// Exercises application form rules and the tailoring counts exposed to future callers.
import { applicationCounts, jobLink, validateApplication } from '@/game/application';

test('requires trimmed company and role and rejects future application dates', () => {
  expect(validateApplication({ company: ' ', role: '', appliedOn: '2026-12-01', jobLink: 'http://example.com' }, '2026-11-30'))
    .toEqual({ company: 'Enter a company.', role: 'Enter a role.', appliedOn: 'Choose today or an earlier date.', jobLink: 'Use https:// for the job link.' });
});

test('normalizes missing schemes and rejects unsupported or malformed links', () => {
  expect(jobLink(' example.com/jobs ')).toEqual({ value: 'https://example.com/jobs' });
  expect(jobLink('')).toEqual({ value: null });
  for (const link of ['http://example.com', 'ftp://example.com', 'https:///example.com', 'https://user@example.com', 'example com']) {
    expect(jobLink(link)).toHaveProperty('error');
  }
});

test('counts only nonblank tailoring notes', () => {
  expect(applicationCounts([{ tailoringNote: null }, { tailoringNote: '  ' }, { tailoringNote: 'Adapted bullets' }]))
    .toEqual({ totalApplications: 3, tailoredApplications: 1 });
});
