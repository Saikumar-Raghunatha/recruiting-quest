// Applies the device's saved appearance preference and provides the current design tokens.

import storage from 'expo-sqlite/kv-store';
import * as SystemUI from 'expo-system-ui';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Appearance, Platform, StyleSheet, useColorScheme, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native';

import { colorsByScheme, type ThemeColors } from '@/theme';
import { readThemePreference, resolveColorScheme, type AppColorScheme, type ThemePreference } from '@/theme/preference';

const STORAGE_KEY = 'recruiting-quest.appearance';

type AppTheme = {
  scheme: AppColorScheme;
  colors: ThemeColors;
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
};

const AppThemeContext = createContext<AppTheme | null>(null);

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const deviceScheme = useColorScheme();
  const [preference, setSavedPreference] = useState<ThemePreference>(() => {
    try {
      return readThemePreference(storage.getItemSync(STORAGE_KEY));
    } catch {
      return 'system';
    }
  });
  const scheme = resolveColorScheme(preference, deviceScheme === 'light' || deviceScheme === 'dark' ? deviceScheme : null);
  const colors = colorsByScheme[scheme];

  useEffect(() => {
    if (Platform.OS === 'ios' || Platform.OS === 'android') {
      Appearance.setColorScheme(preference === 'system' ? 'auto' : preference);
    }
  }, [preference]);

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.background).catch(() => {
      // Screen backgrounds still come from the active palette.
    });
  }, [colors.background]);

  const setPreference = useCallback((next: ThemePreference) => {
    storage.setItemSync(STORAGE_KEY, next);
    setSavedPreference(next);
  }, []);

  const value = useMemo(() => ({ scheme, colors, preference, setPreference }), [scheme, colors, preference, setPreference]);
  return <AppThemeContext.Provider value={value}>{children}</AppThemeContext.Provider>;
}

export function useAppTheme(): AppTheme {
  const value = useContext(AppThemeContext);
  if (!value) throw new Error('useAppTheme must be used inside AppThemeProvider.');
  return value;
}

/** Builds the native style sheets once and chooses the matching one on render. */
export function createThemedStyles<T extends Record<string, ViewStyle | TextStyle | ImageStyle>>(build: (colors: ThemeColors) => T) {
  const styles = {
    light: StyleSheet.create(build(colorsByScheme.light)),
    dark: StyleSheet.create(build(colorsByScheme.dark)),
  };

  return function useThemedStyles(): T {
    return styles[useAppTheme().scheme];
  };
}
