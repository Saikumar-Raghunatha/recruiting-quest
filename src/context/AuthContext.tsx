// Session state and sign up / sign in / sign out, with friendly error messages
// (docs/03 #1-3). Screens call these through useAuth() instead of touching Supabase.

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';

import { config } from '@/config';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/utils/devLog';
import { UserFacingError } from '@/utils/userFacingError';

/** null = success. A non-null string is a short sentence the screen can show inline. */
type AuthResult = { error: string | null };

type AuthContextValue = {
  session: Session | null;
  /** True only while the very first session check is in flight. */
  isLoading: boolean;
  sessionError: string | null;
  retrySession: () => void;
  signUp: (email: string, password: string) => Promise<AuthResult>;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const NOT_CONFIGURED_MESSAGE = 'Supabase is not set up yet. Ask the team to fill in .env.';

/** Turns a raw Supabase/network error into one short, friendly sentence. */
function friendlyAuthError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();

  if (lower.includes('already registered') || lower.includes('already exists')) {
    return 'That email is already registered. Try logging in instead.';
  }
  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    return 'Wrong email or password.';
  }
  if (lower.includes('password')) {
    return 'Password must be at least 6 characters.';
  }
  if (lower.includes('network') || lower.includes('fetch')) {
    return 'No internet connection. Check your connection and try again.';
  }
  return 'Something went wrong. Please try again.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sessionAttempt, setSessionAttempt] = useState(0);

  useEffect(() => {
    if (!config.supabase.isConfigured) {
      setIsLoading(false);
      return;
    }

    let current = true;
    setIsLoading(true);
    setSessionError(null);
    async function loadSession() {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (current) setSession(data.session);
      } catch (error) {
        logSupabaseError('AuthContext.getSession', error);
        if (current) setSessionError('Could not check your login. Check your connection and try again.');
      } finally {
        if (current) setIsLoading(false);
      }
    }
    void loadSession();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => {
      current = false;
      listener.subscription.unsubscribe();
    };
  }, [sessionAttempt]);

  const signUp = async (email: string, password: string): Promise<AuthResult> => {
    if (!config.supabase.isConfigured) return { error: NOT_CONFIGURED_MESSAGE };
    try {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) logSupabaseError('AuthContext.signUp', error);
      if (error) return { error: friendlyAuthError(error) };
      return { error: data.session ? null : 'Check your email to confirm your account, then log in.' };
    } catch (error) {
      logSupabaseError('AuthContext.signUp', error);
      return { error: friendlyAuthError(error) };
    }
  };

  const signIn = async (email: string, password: string): Promise<AuthResult> => {
    if (!config.supabase.isConfigured) return { error: NOT_CONFIGURED_MESSAGE };
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) logSupabaseError('AuthContext.signIn', error);
      return { error: error ? friendlyAuthError(error) : null };
    } catch (error) {
      logSupabaseError('AuthContext.signIn', error);
      return { error: friendlyAuthError(error) };
    }
  };

  const signOut = async () => {
    if (!config.supabase.isConfigured) return;
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch (error) {
      logSupabaseError('AuthContext.signOut', error);
      throw new UserFacingError('Could not log out. Check your connection and try again.');
    }
  };

  const value = useMemo<AuthContextValue>(
    () => ({
      session, isLoading, sessionError, retrySession: () => setSessionAttempt((attempt) => attempt + 1),
      signUp, signIn, signOut,
    }),
    [session, isLoading, sessionError],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside an <AuthProvider>.');
  return ctx;
}
