// Interprets the stored appearance choice and resolves it against the device scheme.

export type AppColorScheme = 'light' | 'dark';
export type ThemePreference = AppColorScheme | 'system';

export function readThemePreference(value: string | null): ThemePreference {
  return value === 'light' || value === 'system' ? value : 'dark';
}

export function resolveColorScheme(preference: ThemePreference, deviceScheme: AppColorScheme | null): AppColorScheme {
  return preference === 'system' ? deviceScheme ?? 'dark' : preference;
}

export function appearanceStorageKey(userId: string): string {
  return `recruiting-quest.appearance.${userId}`;
}
