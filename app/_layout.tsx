// Root layout: providers, the launch gate (docs/03 §3), and the app's navigation stack.
//
// The gate checks three questions in order every time the app opens or the auth state
// changes: logged in? -> profile filled in? -> in a squad? It sends the user to the first
// one that isn't done, so a half-finished sign-up never gets stuck (docs/03 §3).

import { DarkTheme, Stack, ThemeProvider, useRouter, useSegments, type Theme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';

import { ApprovalBanner } from '@/components/ApprovalBanner';
import { RewardOverlay } from '@/components/RewardOverlay';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { GameProvider } from '@/context/GameContext';
import { SquadProvider } from '@/context/SquadContext';
import { getMyProfile, type Profile } from '@/repo/profilesRepo';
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

/**
 * Watches auth + profile state and redirects to the first unfinished step.
 * Always renders its children immediately; app/index.tsx shows a brief spinner
 * on the route Expo Router opens first, until a redirect below moves on.
 */
function LaunchGate({ children }: { children: ReactNode }) {
  const { session, isLoading: isSessionLoading } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isProfileLoading, setIsProfileLoading] = useState(true);
  const segments = useSegments();
  const router = useRouter();

  // Load (or clear) the profile whenever who's logged in changes, and also whenever we
  // move between screens inside (setup) — Onboarding and Squad setup each write to the
  // profile row and then navigate forward, so the cached copy from before that write
  // would otherwise be stale and bounce the user straight back where they came from.
  const setupScreen = segments[0] === '(setup)' ? (segments[1] as string | undefined) : null;

  useEffect(() => {
    if (!session) {
      setProfile(null);
      setIsProfileLoading(false);
      return;
    }

    let isCurrent = true;
    setIsProfileLoading(true);

    getMyProfile(session.user.id)
      .then((result) => {
        if (isCurrent) setProfile(result);
      })
      .catch((error) => {
        // A failed lookup shouldn't crash the app — treat it like "no profile yet"
        // and let the user try again from Onboarding. getMyProfile already logs the
        // raw Supabase error in dev; this just avoids bouncing to Onboarding silently.
        if (__DEV__) console.error('[LaunchGate] profile lookup failed:', error);
        if (isCurrent) setProfile(null);
      })
      .finally(() => {
        if (isCurrent) setIsProfileLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [session?.user.id, setupScreen]);

  // Decide where the user belongs and redirect there if they aren't already.
  useEffect(() => {
    if (isSessionLoading || isProfileLoading) return;

    const group = segments[0] as string | undefined;
    const screen = segments[1] as string | undefined;

    if (!session) {
      if (group !== '(auth)') router.replace('/(auth)/welcome');
      return;
    }

    if (!profile) {
      if (!(group === '(setup)' && screen === 'onboarding')) {
        router.replace('/(setup)/onboarding');
      }
      return;
    }

    if (!profile.squadId) {
      if (!(group === '(setup)' && screen === 'squad-setup')) {
        router.replace('/(setup)/squad-setup');
      }
      return;
    }

    // Logged in, profile filled in, in a squad: leave auth/setup for the tabs.
    if (group === '(auth)' || group === '(setup)' || group === undefined) {
      router.replace('/(tabs)/journey');
    }
  }, [isSessionLoading, isProfileLoading, session, profile, segments, router]);

  return <>{children}</>;
}

function RootNavigator() {
  return (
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
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <GameProvider>
        <SquadProvider>
          <ThemeProvider value={navigationTheme}>
            <StatusBar style="light" />
            <LaunchGate>
              <RootNavigator />
            </LaunchGate>
            <RewardOverlay />
            <ApprovalBanner />
          </ThemeProvider>
        </SquadProvider>
      </GameProvider>
    </AuthProvider>
  );
}
