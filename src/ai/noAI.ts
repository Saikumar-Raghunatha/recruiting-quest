// Leaves all mission copy on the built-in fallback when AI is unavailable.

import type { AIProvider, PersonalizeOutput } from './types';

export class NoAIProvider implements AIProvider {
  readonly name = 'none';

  isConfigured(): boolean {
    return false;
  }

  async personalize(): Promise<PersonalizeOutput> {
    return { missions: [] };
  }
}
