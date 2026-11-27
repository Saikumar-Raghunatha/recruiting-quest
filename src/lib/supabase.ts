// Creates the single Supabase client (docs/01 §4.8), following Supabase's current Expo
// quickstart: the session is persisted on-device with expo-sqlite, and token auto-refresh
// is paused while the app is in the background so it doesn't run when there's no screen to update.

import { AppState } from 'react-native';
import { createClient } from '@supabase/supabase-js';
import AsyncStorage from 'expo-sqlite/kv-store';

import { config } from '@/config';
import { logSupabaseError } from '@/utils/devLog';

// createClient() throws immediately if the URL isn't a valid URL. Without a real .env yet,
// fall back to a harmless placeholder so the app still boots (AGENTS.md rule 7: no crashes).
// Every real call still goes through config.supabase.isConfigured checks in the repo/context
// layer, which show a friendly message instead of trying to reach this placeholder.
const supabaseUrl = config.supabase.isConfigured ? config.supabase.url : 'https://placeholder.supabase.co';
const supabaseKey = config.supabase.isConfigured ? config.supabase.publishableKey : 'placeholder-key';

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Supabase's auth client doesn't know about React Native's app lifecycle on its own.
// Only refresh the session's token while the app is actually on screen.
AppState.addEventListener('change', (state) => {
  if (!config.supabase.isConfigured) return;
  const refresh = state === 'active' ? supabase.auth.startAutoRefresh() : supabase.auth.stopAutoRefresh();
  void refresh.catch((error) => logSupabaseError('Supabase auth refresh', error));
});

export default supabase;
