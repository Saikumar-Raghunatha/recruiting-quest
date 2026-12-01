// Loads personal dashboard data while the Stats tab is in focus.

import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/context/AuthContext';
import { useGame } from '@/context/GameContext';
import { buildDashboardStats } from '@/game/stats';
import { listMyApplications, listMyCoffeeChats, listMyInterviews, type Application, type CoffeeChat, type Interview } from '@/repo/logsRepo';
import { listMyWeekMissions, type WeekMission } from '@/repo/squadsRepo';
import { isThisWeek, mondayOf, toLocalDateString } from '@/utils/dates';
import { userFacingMessage } from '@/utils/userFacingError';

export function useDashboardStats() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const { profile, missions, refresh, isLoading: gameLoading, error: gameError } = useGame();
  const squadId = profile?.squadId;
  const [loaded, setLoaded] = useState<{ userId: string; squadId: string; rows: { applications: Application[]; coffeeChats: CoffeeChat[]; interviews: Interview[] } } | null>(null);
  const [week, setWeek] = useState<{ userId: string; squadId: string; monday: string; rows: WeekMission[] }>();
  const [weekError, setWeekError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [today, setToday] = useState(() => new Date());

  useFocusEffect(useCallback(() => {
    if (!userId || !squadId) return undefined;
    let current = true;
    let read = 0;
    const load = async () => {
      setToday(new Date());
      const request = ++read;
      try {
        const [applications, coffeeChats, interviews] = await Promise.all([
          listMyApplications(userId, squadId),
          listMyCoffeeChats(userId, squadId),
          listMyInterviews(userId, squadId),
          refresh(),
        ]);
        if (current && request === read) {
          setLoaded({ userId, squadId, rows: { applications, coffeeChats, interviews } });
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
  }, [userId, squadId, refresh]));

  const currentMonday = toLocalDateString(mondayOf(today));
  useFocusEffect(useCallback(() => {
    if (!userId || !squadId) return undefined;
    let current = true;
    const start = mondayOf(new Date());
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
    setWeekError(null);
    void listMyWeekMissions(squadId, start, end).then((rows) => {
      if (current) setWeek({ userId, squadId, monday: currentMonday, rows });
    }).catch((err) => {
      if (current) setWeekError(userFacingMessage(err, 'Could not load this week’s missions. Try again.'));
    });
    return () => { current = false; };
  }, [userId, squadId, currentMonday, missions]));

  const stats = loaded && loaded.userId === userId && loaded.squadId === squadId && profile && profile.id === userId
    ? buildDashboardStats(loaded.rows, profile, missions, today)
    : null;
  const isLoading = Boolean(userId && (gameLoading || loaded?.userId !== userId || loaded?.squadId !== squadId) && !error && !gameError);
  const weekMissions = week?.userId === userId && week?.squadId === squadId && week?.monday === currentMonday ? week.rows : null;
  const weekLogs = loaded?.userId === userId && loaded?.squadId === squadId && loaded ? {
    coffeeChats: loaded.rows.coffeeChats.filter(({ chatDate }) => isThisWeek(chatDate, today)).length,
    interviews: loaded.rows.interviews.filter(({ interviewDate }) => isThisWeek(interviewDate, today)).length,
  } : null;
  return { stats, weekMissions, weekLogs, weekError, isLoading, error: error ?? gameError };
}
