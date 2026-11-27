// Selects the configured AI provider from the app environment.

import { config } from '@/config';
import { NoAIProvider } from './noAI';
import { OpenAICompatibleProvider } from './openaiCompatible';
import type { AIProvider } from './types';

export function getProvider(): AIProvider {
  const { provider, baseUrl, model, apiKey, timeoutMs } = config.ai;
  return provider === 'none' || !apiKey
    ? new NoAIProvider()
    : new OpenAICompatibleProvider(provider, baseUrl, model, apiKey, timeoutMs);
}
