// Offers one low-pressure follow-up and keeps its actions scoped to that reminder.
import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { useFollowUps } from '@/context/FollowUpContext';
import type { FollowUpReminder } from '@/reminders/reconcile';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';

export function FollowUpNudgeCard({ reminder, more, onDraft, onMore, squadId }: {
  reminder: FollowUpReminder;
  squadId: string;
  more: number;
  onDraft: () => void;
  onMore: () => void;
}) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const { markDone, updateJourneyNudge } = useFollowUps();
  const [pending, setPending] = useState(false);
  const operation = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const note = reminder.note?.trim();

  function changeNudge(action: 'dismiss' | 'snooze') {
    if (operation.current) return;
    try {
      updateJourneyNudge(squadId, reminder.chatId, reminder.at, action);
    } catch {
      setMessage(action === 'snooze' ? 'Couldn’t move this reminder. Try again.' : 'Couldn’t dismiss this nudge. Try again.');
    }
  }

  async function done() {
    if (operation.current) return;
    operation.current = true;
    setPending(true);
    setMessage(null);
    try {
      await markDone(squadId, reminder.chatId);
    } catch {
      setMessage('Couldn’t mark the follow-up done. Try again.');
    } finally {
      operation.current = false;
      setPending(false);
    }
  }

  return (
    <Card style={styles.card}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.title}>A little follow-up</Text>
        <AccessiblePressable accessibilityLabel="Dismiss follow-up nudge" disabled={pending}
          style={styles.dismiss} onPress={() => changeNudge('dismiss')}>
          <Ionicons accessible={false} name="close" size={fontSizes.xl} color={colors.textMuted} />
        </AccessiblePressable>
      </View>
      <Text style={styles.copy}>A short, warm note to {reminder.name} at {reminder.company} is a lovely way to stay in touch.</Text>
      {note ? <Text style={styles.note} numberOfLines={3}>You remembered “{note}”</Text> : null}
      <Button label="Draft a note" onPress={onDraft} disabledReason={pending ? 'Finishing the follow-up.' : undefined} />
      <View style={styles.actions}>
        <AccessiblePressable disabled={pending} onPress={() => changeNudge('snooze')}>
          <Text style={styles.action}>Remind me tomorrow</Text>
        </AccessiblePressable>
        <AccessiblePressable disabled={pending} accessibilityState={{ busy: pending }} onPress={() => void done()}>
          <Text style={styles.action}>{pending ? 'Saving…' : 'Done'}</Text>
        </AccessiblePressable>
      </View>
      {more > 0 ? (
        <AccessiblePressable accessibilityRole="link" accessibilityLabel={`View ${more} more due follow-ups in Log`}
          style={styles.more} onPress={onMore}>
          <Text style={styles.action}>+{more} more</Text>
        </AccessiblePressable>
      ) : null}
      {message ? <Text accessibilityLiveRegion="polite" style={styles.note}>{message}</Text> : null}
    </Card>
  );
}

const useStyles = createThemedStyles((colors) => ({
  card: { backgroundColor: colors.surfaceAlt, borderColor: colors.accentButton, gap: spacing.sm },
  heading: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.text, fontSize: fontSizes.lg, fontWeight: fontWeights.bold, flexShrink: 1 },
  dismiss: { alignItems: 'center' },
  copy: { color: colors.text, fontSize: fontSizes.md },
  note: { color: colors.textMuted, fontSize: fontSizes.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg },
  action: { color: colors.text, fontSize: fontSizes.sm, fontWeight: fontWeights.semibold, textDecorationLine: 'underline' },
  more: { alignSelf: 'flex-start' },
}));
