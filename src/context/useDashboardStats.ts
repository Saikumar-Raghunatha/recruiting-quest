// Loads personal dashboard data while the Stats tab is in focus.

import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/context/AuthContext';
import { useGame } from '@/context/GameContext';
import { buildDashboardStats, type StatsRows } from '@/game/stats';
import { listMyApplications, listMyCoffeeChats, listMyInterviews } from '@/repo/logsRepo';
import { toLocalDateString } from '@/utils/dates';
import { userFacingMessage } from '@/utils/userFacingError';

export function useDashboardStats() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const { profile, missions, refresh, isLoading: gameLoading, error: gameError } = useGame();
  const [loaded, setLoaded] = useState<{ userId: string; rows: StatsRows } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [today, setToday] = useState(() => new Date());

  useFocusEffect(useCallback(() => {
    if (!userId) return undefined;
    let current = true;
    let read = 0;
    const load = async () => {
      setToday(new Date());
      const request = ++read;
      try {
        const [applications, coffeeChats, interviews] = await Promise.all([
          listMyApplications(userId),
          listMyCoffeeChats(userId),
          listMyInterviews(userId),
          refresh(),
        ]);
        if (current && request === read) {
          setLoaded({ userId, rows: { applications, coffeeChats, interviews } });
          setError(null);
        }
      } catch (err) {
        if (current && request === read) {
          setError(userFacingMessage(err, 'Could not load your stats. Try again.'));
        }
      }
    };
    void load();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load();
    });
    const timer = setInterval(() => {
      const now = new Date();
      setToday((day) => toLocalDateString(day) === toLocalDateString(now) ? day : now);
    }, 30_000);
    return () => {
      current = false;
      clearInterval(timer);
      subscription.remove();
    };
  }, [userId, refresh]));

  const stats = loaded && loaded.userId === userId && profile && profile.id === userId
    ? buildDashboardStats(loaded.rows, profile, missions, today)
    : null;
  const isLoading = Boolean(userId && (gameLoading || loaded?.userId !== userId) && !error && !gameError);
  return { stats, isLoading, error: error ?? gameError };
}
