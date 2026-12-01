// Checks the interview brief validation and the type-specific question lists.

import { mockInterviewQuestions, validateMockInterviewBrief, type MockInterviewType } from '@/game/mockInterview';

const brief = {
  company: 'Northwind', role: 'Product Analyst', type: 'mixed' as const, jobUrl: '', topics: [], note: '',
};

test.each<[MockInterviewType, string]>([
  ['behavioral', 'Tell me about a time you disagreed with a teammate.'],
  ['case', 'How would you size this market?'],
  ['technical', 'Walk me through how you would check data quality.'],
  ['product_sense', 'How would you improve this product for a new user group?'],
  ['mixed', 'How would you size this market?'],
])('offers nine distinct questions for %s, including three tailored to the role', (type, example) => {
  const questions = mockInterviewQuestions({ ...brief, type });
  expect(questions).toContain(example);
  expect(new Set(questions).size).toBe(9);
  expect(questions.filter((question) => /Northwind|Product Analyst/.test(question))).toHaveLength(3);
});

test('accepts the required fields with optional text left blank', () => {
  expect(validateMockInterviewBrief('reviewer', { ...brief, company: ' Northwind ' })).toEqual({
    reviewerId: 'reviewer', brief: { ...brief, jobUrl: null },
  });
});

test('normalizes a valid HTTPS job description link for storage', () => {
  expect(validateMockInterviewBrief('reviewer', { ...brief, jobUrl: 'https://ex%61mple.com:/jobs' }).brief.jobUrl)
    .toBe('https://example.com/jobs');
});

test.each(['http://example.com', 'example.com', 'https://', 'https://user:password@example.com'])(
  'rejects the invalid job description link %s', (jobUrl) => {
    expect(() => validateMockInterviewBrief('reviewer', { ...brief, jobUrl })).toThrow('HTTPS');
  },
);

test('requires a different selectable squadmate, company, and role in the form flow', () => {
  expect(() => validateMockInterviewBrief(null, brief)).toThrow('Choose a squadmate');
  expect(() => validateMockInterviewBrief('reviewer', { ...brief, company: ' ' })).toThrow('Enter a company');
  expect(() => validateMockInterviewBrief('reviewer', { ...brief, role: ' ' })).toThrow('Enter a role');
});
