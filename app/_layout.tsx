// Root layout: providers, the launch gate (docs/03 §3), and the app's navigation stack.
//
// The gate checks three questions in order every time the app opens or the auth state
// changes: logged in? -> profile filled in? -> in a squad? It sends the user to the first
// one that isn't done, so a half-finished sign-up never gets stuck (docs/03 §3).

import { useLinkingURL } from 'expo-linking';
import { Ionicons } from '@expo/vector-icons';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider as NavigationThemeProvider, useGlobalSearchParams, useRouter, useSegments, type Theme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { AccessiblePressable } from '@/components/AccessiblePressable';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApprovalBanner, ApprovalBannerProvider } from '@/components/ApprovalBanner';
import { Button } from '@/components/Button';
import { EncouragementBanner } from '@/components/EncouragementBanner';
import { LeadReferralBanner } from '@/components/LeadReferralBanner';
import { RewardOverlay } from '@/components/RewardOverlay';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { EncouragementProvider } from '@/context/EncouragementContext';
import { FollowUpProvider } from '@/context/FollowUpContext';
import { RequestNudgeProvider } from '@/context/RequestNudgeContext';
import { GameProvider } from '@/context/GameContext';
import { LeadsProvider } from '@/context/LeadsContext';
import { SquadProvider } from '@/context/SquadContext';
import { useFollowUpNavigation } from '@/reminders/useFollowUpNavigation';
import { getMyProfile, type Profile } from '@/repo/profilesRepo';
import { fontFamilies, fontSizes, spacing } from '@/theme';
import { AppThemeProvider, createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import { squadInviteCode } from '@/utils/squadInvite';
import { userFacingMessage } from '@/utils/userFacingError';

/**
 * Watches auth + profile state and redirects to the first unfinished step.
 * Always renders its children immediately; app/index.tsx shows a brief spinner
 * on the route Expo Router opens first, until a redirect below moves on.
 */
function LaunchGate({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const { session, isLoading: isSessionLoading, sessionError, retrySession } = useAuth();
  const userId = session?.user.id;
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [lookup, setLookup] = useState<{ key: string; profile: Profile | null; error: string | null } | null>(null);
  const segments = useSegments();
  const { code } = useGlobalSearchParams<{ code?: string }>();
  const linkingUrl = useLinkingURL();
  const [pendingInvite, setPendingInvite] = useState<string | null>(null);
  const incomingInvite = segments[0] as string === 'join-squad' && typeof code === 'string' && /^[A-Z0-9]{6}$/i.test(code)
    ? code.toUpperCase() : null;
  useEffect(() => {
    const linkCode = squadInviteCode(linkingUrl);
    if (linkCode) setPendingInvite(linkCode);
  }, [linkingUrl]);
  useEffect(() => {
    if (incomingInvite) setPendingInvite(incomingInvite);
  }, [incomingInvite]);
  const router = useRouter();

  // Load (or clear) the profile whenever who's logged in changes, and also whenever we
  // move between screens inside (setup) — Onboarding and Squad setup each write to the
  // profile row and then navigate forward, so the cached copy from before that write
  // would otherwise be stale and bounce the user straight back where they came from.
  const setupScreen = segments[0] === '(setup)' ? (segments[1] as string | undefined) : null;
  const lookupKey = JSON.stringify([userId, setupScreen, profileAttempt]);
  const currentLookup = lookup?.key === lookupKey ? lookup : null;
  const group = segments[0] as string | undefined;
  const canOpenFollowUp = !isSessionLoading && !sessionError && Boolean(currentLookup?.profile)
    && Boolean(group) && group !== '(auth)' && group !== 'join-squad' && !incomingInvite && !pendingInvite;
  useFollowUpNavigation(canOpenFollowUp ? userId ?? null : null, group === '(tabs)');

  useEffect(() => {
    if (!userId) {
      setLookup(null);
      return;
    }
    if (isSessionLoading || sessionError) return;

    let isCurrent = true;

    getMyProfile(userId)
      .then((result) => {
        if (isCurrent) setLookup({ key: lookupKey, profile: result, error: null });
      })
      .catch((error) => {
        if (isCurrent) {
          setLookup({
            key: lookupKey,
            profile: null,
            error: userFacingMessage(error, 'Could not load your profile. Check your connection and try again.'),
          });
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [userId, lookupKey, isSessionLoading, sessionError]);

  // Decide where the user belongs and redirect there if they aren't already.
  useEffect(() => {
    if (isSessionLoading || sessionError) return;

    const screen = segments[1] as string | undefined;

    if (!userId) {
      if (group !== '(auth)') router.replace('/(auth)/welcome');
      return;
    }

    if (!currentLookup || currentLookup.error) return;
    const { profile } = currentLookup;
    if (!profile) {
      if (!(group === '(setup)' && screen === 'onboarding')) {
        router.replace('/(setup)/onboarding');
      }
      return;
    }

    if (incomingInvite || pendingInvite) {
      setPendingInvite(null);
      router.replace({ pathname: '/(setup)/squad-setup', params: { code: incomingInvite ?? pendingInvite! } });
      return;
    }

    if (group === '(auth)' || group === undefined || group === 'join-squad') {
      router.replace(profile.squadId ? '/(tabs)/journey' : '/(setup)/squad-setup');
    }
  }, [isSessionLoading, sessionError, userId, currentLookup, group, segments, router, incomingInvite, pendingInvite]);

  const error = sessionError ?? currentLookup?.error;
  const isRetrying = isSessionLoading || (userId && !currentLookup);
  return (
    <>
      {children}
      {error || isRetrying ? (
        <SafeAreaView style={styles.launchStatus}>
          {error ? (
            <>
              <Text accessibilityRole="alert" style={styles.launchError}>{error}</Text>
              <Button label="Try again" onPress={sessionError ? retrySession : () => setProfileAttempt((attempt) => attempt + 1)} />
            </>
          ) : <ActivityIndicator color={colors.textMuted} />}
        </SafeAreaView>
      ) : null}
    </>
  );
}

const useStyles = createThemedStyles((colors) => ({
  scene: { flex: 1 },
  launchStatus: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.background,
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.xl,
  },
  launchError: { color: colors.text, fontSize: fontSizes.md },
  modalClose: { padding: spacing.sm },
}));

function StackScene({ children, hasHeader }: { children: ReactNode; hasHeader: boolean }) {
  const styles = useStyles();
  if (hasHeader) {
    // The opaque native header already places this scene below its measured height.
    return (
      <SafeAreaView style={styles.scene} edges={['left', 'right', 'bottom']}>
        <ApprovalBanner />
        <EncouragementBanner />
        <LeadReferralBanner />
        {children}
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.scene}>
      {children}
      <ApprovalBanner overlay />
      <EncouragementBanner overlay />
      <LeadReferralBanner overlay />
    </View>
  );
}

function RootNavigator() {
  const styles = useStyles();
  const { colors, fontsLoaded } = useAppTheme();
  const router = useRouter();
  const modalOptions = {
    presentation: 'modal',
    headerShown: true,
    headerBackVisible: false,
    headerLeft: () => router.canGoBack() ? (
      <AccessiblePressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={() => router.back()}
        style={styles.modalClose}>
        <Ionicons name="close" size={fontSizes.xl} color={colors.text} />
      </AccessiblePressable>
    ) : null,
  } as const;

  return (
    <Stack
      screenLayout={({ children, options }) => (
        <StackScene hasHeader={options.headerShown === true}>{children}</StackScene>
      )}
      screenOptions={{
        headerShown: false,
        headerTransparent: false,
        headerStyle: { backgroundColor: colors.surface },
        headerTitleStyle: { color: colors.text, fontFamily: fontsLoaded ? fontFamilies.bold : undefined },
        headerTintColor: colors.text,
        headerBackButtonDisplayMode: 'minimal',
        scrollEdgeEffects: { top: 'hidden' },
        contentStyle: { backgroundColor: colors.background },
      }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(setup)" />
      <Stack.Screen name="(tabs)" options={{ title: 'Recruiting Quest' }} />
      <Stack.Screen name="mission/[id]" options={{ headerShown: true, title: 'Mission' }} />
      <Stack.Screen name="archived-squads" options={{ headerShown: true, title: 'Archived squads' }} />
      <Stack.Screen name="encouragements" options={{ headerShown: true, title: 'Encouragements' }} />
      <Stack.Screen name="join-squad" />
      <Stack.Screen name="sponsorship-board" options={{ headerShown: true, title: 'Sponsorship Board' }} />
      <Stack.Screen name="settings" options={{ headerShown: true, title: 'Settings' }} />
      <Stack.Screen
        name="log-entry"
        options={{ ...modalOptions, title: 'Log entry' }}
      />
      <Stack.Screen
        name="review/[requestId]"
        options={{ ...modalOptions, title: 'Review request' }}
      />
    </Stack>
  );
}

function AppNavigation() {
  const { colors, scheme } = useAppTheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navigationTheme: Theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.text,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
      notification: colors.danger,
    },
  };

  return (
    <NavigationThemeProvider value={navigationTheme}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <ApprovalBannerProvider>
        <LaunchGate>
          <RootNavigator />
        </LaunchGate>
      </ApprovalBannerProvider>
      <RewardOverlay />
    </NavigationThemeProvider>
  );
}

function ThemedApp() {
  const { session } = useAuth();
  return (
    <AppThemeProvider userId={session?.user.id}>
      <GameProvider>
        <SquadProvider>
          <EncouragementProvider>
            <LeadsProvider>
              <FollowUpProvider>
                <RequestNudgeProvider><AppNavigation /></RequestNudgeProvider>
              </FollowUpProvider>
            </LeadsProvider>
          </EncouragementProvider>
        </SquadProvider>
      </GameProvider>
    </AppThemeProvider>
  );
}

export default function RootLayout() {
  return <AuthProvider><ThemedApp /></AuthProvider>;
}
