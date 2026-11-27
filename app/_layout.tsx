// Root layout: the dark navigation theme and the app's stack. The launch gate arrives in Step 2.

import { DarkTheme, Stack, ThemeProvider, type Theme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { colors } from '@/theme';

/** React Navigation's dark theme, repainted with our palette so headers match the screens. */
const navigationTheme: Theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.accent,
    background: colors.background,
    card: colors.surface,
    text: colors.text,
    border: colors.border,
    notification: colors.accent,
  },
};

export default function RootLayout() {
  return (
    <ThemeProvider value={navigationTheme}>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(setup)" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="mission/[id]" options={{ headerShown: true, title: 'Mission' }} />
        <Stack.Screen name="settings" options={{ headerShown: true, title: 'Settings' }} />
        <Stack.Screen
          name="log-entry"
          options={{ presentation: 'modal', headerShown: true, title: 'Log entry' }}
        />
        <Stack.Screen
          name="review/[requestId]"
          options={{ presentation: 'modal', headerShown: true, title: 'Review request' }}
        />
      </Stack>
    </ThemeProvider>
  );
}
