// Interprets the stored appearance choice and resolves it against the device scheme.

export type AppColorScheme = 'light' | 'dark';
export type ThemePreference = AppColorScheme | 'system';

export function readThemePreference(value: string | null): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function resolveColorScheme(preference: ThemePreference, deviceScheme: AppColorScheme | null): AppColorScheme {
  return preference === 'system' ? deviceScheme ?? 'dark' : preference;
}
