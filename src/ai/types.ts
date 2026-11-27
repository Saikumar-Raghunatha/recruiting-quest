// Defines the provider contract and the allowed personalization payload (docs/04 §6.3).

export interface AIProvider {
  name: 'gemini' | 'openai' | 'claude' | 'none';
  isConfigured(): boolean;
  personalize(input: PersonalizeInput): Promise<PersonalizeOutput>;
}

export type PersonalizeInput = {
  targetRole: string;
  currentStage: number;
  daysToTarget: number;
  weeklyHours: number;
  stats: { totalApplications: number; responseRatePct: number; interviews: number; offers: number; coffeeChats: number };
  missions: { id: string; templateKey: string; title: string; description: string; reason?: string }[];
};

export type PersonalizeOutput = {
  missions: { id: string; title: string; tip: string }[];
};
