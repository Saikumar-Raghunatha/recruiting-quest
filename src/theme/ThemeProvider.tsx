// Applies the active palette and loads the bundled typefaces for themed styles.

import { useFonts } from 'expo-font';
import storage from 'expo-sqlite/kv-store';
import * as SystemUI from 'expo-system-ui';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Appearance, Platform, StyleSheet, useColorScheme, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native';

import { colorsByScheme, fontFamilies, fontWeights, type ThemeColors } from '@/theme';
import { appearanceStorageKey, readThemePreference, resolveColorScheme, type AppColorScheme, type ThemePreference } from '@/theme/preference';

const fontAssets = {
  [fontFamilies.regular]: require('../../assets/fonts/Nunito-Regular.ttf'),
  [fontFamilies.semibold]: require('../../assets/fonts/Nunito-SemiBold.ttf'),
  [fontFamilies.bold]: require('../../assets/fonts/Nunito-Bold.ttf'),
};

type AppTheme = {
  scheme: AppColorScheme;
  colors: ThemeColors;
  fontsLoaded: boolean;
  preference: ThemePreference;
  setPreference: (value: ThemePreference) => void;
};

const AppThemeContext = createContext<AppTheme | null>(null);

export function AppThemeProvider({ children, userId }: { children: ReactNode; userId?: string }) {
  const deviceScheme = useColorScheme();
  const [selection, setSelection] = useState<{ userId: string; value: ThemePreference }>();
  const saved = useMemo(() => {
    if (userId) {
      try {
        return readThemePreference(storage.getItemSync(appearanceStorageKey(userId)));
      } catch {
        return 'dark';
      }
    }
    return 'dark';
  }, [userId]);
  const preference = selection && selection.userId === userId ? selection.value : saved;
  const scheme = resolveColorScheme(preference, deviceScheme === 'light' ? 'light' : deviceScheme === 'dark' ? 'dark' : null);
  const colors = colorsByScheme[scheme];
  const [fontsLoaded] = useFonts(fontAssets);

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

  function setPreference(value: ThemePreference) {
    if (!userId) return;
    storage.setItemSync(appearanceStorageKey(userId), value);
    setSelection({ userId, value });
  }

  return (
    <AppThemeContext.Provider value={{ scheme, colors, fontsLoaded, preference, setPreference }}>
      {children}
    </AppThemeContext.Provider>
  );
}

export function useAppTheme(): AppTheme {
  const value = useContext(AppThemeContext);
  if (!value) throw new Error('useAppTheme must be used inside AppThemeProvider.');
  return value;
}

type NativeStyles = Record<string, ViewStyle | TextStyle | ImageStyle>;

function withNunito<T extends NativeStyles>(styles: T): T {
  return Object.fromEntries(Object.entries(styles).map(([name, style]) => {
    if (!('fontWeight' in style) && !('fontSize' in style)) return [name, style];

    // The bundled files encode their own weight. Applying a system weight can override the face.
    const { fontWeight, ...rest } = style;
    const fontFamily = fontWeight === fontWeights.bold ? fontFamilies.bold
      : fontWeight === fontWeights.semibold || fontWeight === fontWeights.medium ? fontFamilies.semibold
      : fontFamilies.regular;
    return [name, { ...rest, fontFamily }];
  })) as T;
}

/** Builds style sheets once and uses system type while the local font files load. */
export function createThemedStyles<T extends NativeStyles>(build: (colors: ThemeColors) => T) {
  const light = build(colorsByScheme.light);
  const dark = build(colorsByScheme.dark);
  const system = { light: StyleSheet.create(light), dark: StyleSheet.create(dark) };
  const nunito = { light: StyleSheet.create(withNunito(light)), dark: StyleSheet.create(withNunito(dark)) };

  return function useThemedStyles(): T {
    const { scheme, fontsLoaded } = useAppTheme();
    return (fontsLoaded ? nunito : system)[scheme];
  };
}
