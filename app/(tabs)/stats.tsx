// Stats tab: personal recruiting totals and a comparison of this week with last week.

import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card } from '@/components/Card';
import { FirstApplicationCard } from '@/components/FirstApplicationCard';
import { HeaderBar } from '@/components/HeaderBar';
import { StatTile } from '@/components/StatTile';
import { useDashboardStats } from '@/context/useDashboardStats';
import { useLeads } from '@/context/LeadsContext';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';

export default function StatsScreen() {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const { stats, weekMissions, weekLogs, weekError, isLoading, error } = useDashboardStats();
  const { myReferralsReceivedCount } = useLeads();
  const isEmpty = stats && stats.totalApplications === 0 && stats.interviews === 0
    && stats.coffeeChats === 0 && stats.missionsCompleted === 0 && stats.totalXp === 0;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <HeaderBar />
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>Stats</Text>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {isLoading ? <ActivityIndicator color={colors.textMuted} /> : null}
        {!stats && !isLoading && !error ? <Text style={styles.comparison}>Your profile is still getting ready.</Text> : null}
        {isEmpty && !error ? <FirstApplicationCard /> : null}
        {stats ? (
          <Card>
            <Text accessibilityRole="header" style={styles.heading}>My week</Text>
            {weekLogs ? <Text style={styles.comparison}>
              {stats.applicationsThisWeek} applications · {weekLogs.coffeeChats} coffee chats · {weekLogs.interviews} interviews
            </Text> : null}
            {weekError ? <Text accessibilityRole="alert" style={styles.error}>{weekError}</Text> : null}
            {weekMissions ? <Text style={styles.comparison}>{weekMissions.length} missions completed</Text> : null}
            {weekMissions?.map((mission) => (
              <Text key={mission.mission_id} style={styles.comparison}>
                {mission.title}{mission.squads.length > 0 ? ` · ${mission.squads.map(({ name }) => name).join(', ')}` : ''}
              </Text>
            ))}
          </Card>
        ) : null}
        {stats && !isEmpty ? (
          <>
            <View style={styles.row}>
              <StatTile label="Applications sent" value={stats.totalApplications} />
              <StatTile label="Response rate" value={stats.totalApplications > 0 ? stats.responsePercent : '—'} />
            </View>
            <View style={styles.row}>
              <StatTile label="Interviews" value={stats.interviews} />
              <StatTile label="Coffee chats" value={stats.coffeeChats} />
            </View>
            <View style={styles.row}>
              <StatTile label="Missions completed" value={stats.missionsCompleted} />
              <StatTile label="Total XP" value={stats.totalXp} />
            </View>
            {myReferralsReceivedCount > 0 ? (
              <View style={styles.row}>
                <StatTile label="Referrals received" value={myReferralsReceivedCount} />
              </View>
            ) : null}
            {stats.totalApplications > 0 ? (
              <Card>
                <Text accessibilityRole="header" style={styles.heading}>This week</Text>
                <Text style={styles.comparison}>
                  {stats.direction} {stats.applicationsThisWeek} applications · {stats.applicationsLastWeek} last week
                </Text>
              </Card>
            ) : (
              <Text style={styles.comparison}>Your response rate will appear after your first application.</Text>
            )}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = createThemedStyles((colors) => ({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { gap: spacing.xl, padding: spacing.xl, paddingBottom: spacing.xxxl },
  row: { flexDirection: 'row', gap: spacing.md },
  title: { color: colors.text, fontSize: fontSizes.display, fontWeight: fontWeights.bold },
  heading: { color: colors.text, fontSize: fontSizes.lg, fontWeight: fontWeights.bold },
  comparison: { color: colors.textMuted, fontSize: fontSizes.md },
  error: { color: colors.danger, fontSize: fontSizes.sm },
}));
