// Logs the raw Supabase/Postgres error in development only, so the real cause (message,
// code, details, hint) is visible in the Metro/Expo logs instead of just the friendly
// message shown on screen (AGENTS.md §4.5, §7).

export function logSupabaseError(label: string, error: unknown): void {
  if (!__DEV__) return;

  if (error && typeof error === 'object') {
    const { message, code, details, hint } = error as Record<string, unknown>;
    console.error(`[${label}]`, { message, code, details, hint });
  } else {
    console.error(`[${label}]`, error);
  }
}
