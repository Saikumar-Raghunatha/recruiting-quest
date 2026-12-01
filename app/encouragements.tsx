// Encouragements: received cheers and nudges (Nudge & Cheer). Opens from the banner or
// from Squad's unread entry point; marks every unread row read as soon as it opens.

import { useEffect } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';

import { Card } from '@/components/Card';
import { useEncouragements } from '@/context/EncouragementContext';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';
import { timeAgo } from '@/utils/dates';

export default function EncouragementsScreen() {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const { received, isLoading, error, senderName, markAllRead } = useEncouragements();

  useEffect(() => {
    void markAllRead();
  }, [markAllRead]);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {isLoading ? <ActivityIndicator color={colors.textMuted} /> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {!isLoading && received.length === 0 && !error ? (
        <Text style={styles.empty}>No cheers or nudges yet. They’ll show up here.</Text>
      ) : null}
      {received.map((item) => (
        <Card key={item.id}>
          <View style={styles.row}>
            <Text style={styles.icon}>{item.kind === 'cheer' ? '👏' : '👋'}</Text>
            <View style={styles.body}>
              <Text style={styles.title}>
                {senderName(item.senderId)} {item.kind === 'cheer' ? 'cheered you' : 'nudged you'}
              </Text>
              {item.message ? <Text style={styles.message}>{item.message}</Text> : null}
              <Text style={styles.time}>{timeAgo(item.createdAt)}</Text>
            </View>
          </View>
        </Card>
      ))}
    </ScrollView>
  );
}

const useStyles = createThemedStyles((colors) => ({
  content: { padding: spacing.lg, gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  icon: { fontSize: fontSizes.xl },
  body: { flex: 1, gap: spacing.xs },
  title: { color: colors.text, fontSize: fontSizes.md, fontWeight: fontWeights.semibold },
  message: { color: colors.textMuted, fontSize: fontSizes.sm },
  time: { color: colors.textMuted, fontSize: fontSizes.xs },
  empty: { color: colors.textMuted, fontSize: fontSizes.sm },
  error: { color: colors.danger, fontSize: fontSizes.sm },
}));
