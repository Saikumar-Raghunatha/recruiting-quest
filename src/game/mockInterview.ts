// Defines the interview brief and builds a question list locally from fixed prompts.

import { jobLink } from './application';

export const MOCK_INTERVIEW_TYPES = {
  behavioral: 'Behavioral', case: 'Case', technical: 'Technical', product_sense: 'Product sense', mixed: 'Mixed',
} as const;

export type MockInterviewType = keyof typeof MOCK_INTERVIEW_TYPES;
export const MOCK_INTERVIEW_NOTE_LIMIT = 280;

export type MockInterviewBrief = {
  company: string;
  role: string;
  type: MockInterviewType;
  jobUrl: string | null;
  topics: string[];
  note: string;
};

export type MockInterviewFeedback = {
  strongestAnswer: string;
  improvement: string;
  score: number;
  comment: string;
};

export function validateMockInterviewBrief(reviewerId: string | null, input: MockInterviewBrief) {
  if (!reviewerId) throw new Error('Choose a squadmate.');
  const company = input.company.trim();
  const role = input.role.trim();
  if (!company) throw new Error('Enter a company.');
  if (!role) throw new Error('Enter a role.');
  const link = input.jobUrl?.trim() ?? '';
  const validatedLink = jobLink(link);
  if ((link && !/^https:\/\//i.test(link)) || validatedLink.error) {
    throw new Error('Enter a valid HTTPS job description link.');
  }
  const brief: MockInterviewBrief = {
    company, role, type: input.type, jobUrl: validatedLink.value ? new URL(validatedLink.value).toString() : null,
    topics: input.topics.map((topic) => topic.trim()).filter(Boolean),
    note: input.note.trim(),
  };
  return { reviewerId, brief };
}

const behavioral = [
  'Tell me about a time you disagreed with a teammate.',
  'Describe a time you made a mistake and what you learned from it.',
  'Tell me about a time you influenced a decision without being in charge.',
  'How have you handled competing deadlines?',
  'Tell me about a time you changed your approach after getting feedback.',
  'Give an example of explaining a difficult idea to someone outside your field.',
];

const caseQuestions = [
  'How would you size this market?',
  'What would you ask to clarify the client’s goal?',
  'How would you break this problem into smaller parts?',
  'A key metric fell last month. What would you investigate first?',
  'Which assumption would you test before making a recommendation?',
  'How would you summarize your recommendation and its biggest risk?',
];

const technical = [
  'Walk me through how you would check data quality.',
  'How would you investigate a dashboard number that changed overnight?',
  'How would you handle missing values before drawing a conclusion?',
  'When might a join inflate your results, and how would you catch it?',
  'How would you decide whether an experiment result is reliable?',
  'How would you make an analysis easy for a teammate to reproduce?',
];

const productSense = [
  'How would you improve this product for a new user group?',
  'Which user problem would you investigate first, and why?',
  'What would you measure to see if your change worked?',
  'How would you prioritize two features with different benefits?',
  'What would you do if sign-ups rose but retention fell?',
  'How would you test your smallest useful change?',
];

const questionSets: Record<MockInterviewType, readonly string[]> = {
  behavioral,
  case: caseQuestions,
  technical,
  product_sense: productSense,
  mixed: [behavioral[0], behavioral[1], caseQuestions[0], caseQuestions[3], technical[0], productSense[0]],
};

export function mockInterviewQuestions({ company, role, type }: Pick<MockInterviewBrief, 'company' | 'role' | 'type'>): string[] {
  return [
    ...questionSets[type],
    `Why do you want to work at ${company}?`,
    `What makes you a fit for ${role}?`,
    `What would you want to learn in your first month as ${role} at ${company}?`,
  ];
}
