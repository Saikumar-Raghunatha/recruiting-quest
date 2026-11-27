// Reads every EXPO_PUBLIC_* value from .env in one place, with safe defaults (docs/01 §6).

/** Which AI backend to call. "none" means rules-only text. */
export type AIProviderName = 'gemini' | 'openai' | 'claude' | 'none';

const AI_PROVIDER_NAMES: readonly AIProviderName[] = ['gemini', 'openai', 'claude', 'none'];

/** Trimmed env value, or undefined when it is missing or blank. */
function readString(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** Only the literal string "true" turns a flag on, so a blank value is always off. */
function readBoolean(value: string | undefined): boolean {
  return readString(value)?.toLowerCase() === 'true';
}

const supabaseUrl = readString(process.env.EXPO_PUBLIC_SUPABASE_URL) ?? '';
const supabasePublishableKey = readString(process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ?? '';

const aiApiKey = readString(process.env.EXPO_PUBLIC_AI_API_KEY) ?? '';
const requestedProvider = readString(process.env.EXPO_PUBLIC_AI_PROVIDER)?.toLowerCase();

// Fall back to "none" when the name is unknown, or when there is no key to call with.
const namedProvider: AIProviderName = AI_PROVIDER_NAMES.includes(requestedProvider as AIProviderName)
  ? (requestedProvider as AIProviderName)
  : 'none';
const aiProvider: AIProviderName = aiApiKey ? namedProvider : 'none';

export const config = {
  supabase: {
    url: supabaseUrl,
    publishableKey: supabasePublishableKey,
    /** False when .env is missing values; screens show a friendly message instead of crashing. */
    isConfigured: Boolean(supabaseUrl && supabasePublishableKey),
  },
  ai: {
    /** "none" whenever there is no key, so the rule-based fallback runs. */
    provider: aiProvider,
    baseUrl: readString(process.env.EXPO_PUBLIC_AI_BASE_URL) ?? '',
    model: readString(process.env.EXPO_PUBLIC_AI_MODEL) ?? '',
    apiKey: aiApiKey,
    /** True only when a real provider and a key are both present. */
    isConfigured: aiProvider !== 'none',
    /** Never block the UI on the AI (AGENTS.md rule 5). */
    timeoutMs: 8000,
  },
  /** Shows the testing shortcuts on the Me tab. Must be false for the demo. */
  devTools: readBoolean(process.env.EXPO_PUBLIC_DEV_TOOLS),
} as const;

export default config;
