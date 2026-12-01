// Shows the themed local-day calendar and time choices in a bottom sheet.
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { Button } from '@/components/Button';
import { FollowUpTimeOptions } from '@/components/FollowUpTimeOptions';
import { followUpTime, followUpTimeOf, localFollowUp } from '@/game/followUp';
import { fontSizes, fontWeights, minTapTarget, radii, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';
import { localDay } from '@/utils/dates';

const weekdays = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export function FollowUpPickerSheet({ initial, visible, onClose, onDismiss, onSelect, neutralToday = false }: {
  initial: Date;
  neutralToday?: boolean;
  visible: boolean;
  onDismiss: () => void;
  onClose: () => void;
  onSelect: (at: Date) => void;
}) {
  const styles = useStyles();
  const today = localDay(new Date());
  const firstDate = initial >= today ? initial : today;
  const [day, setDay] = useState(() => localDay(firstDate));
  const [month, setMonth] = useState(() => new Date(day.getFullYear(), day.getMonth(), 1));
  const [time, setTime] = useState(() => followUpTimeOf(initial));
  const [error, setError] = useState<string | null>(null);
  const firstWeekday = (month.getDay() + 6) % 7;
  const monthLength = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const currentMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const dates = Array.from({ length: Math.ceil((firstWeekday + monthLength) / 7) * 7 }, (_, index) => index - firstWeekday + 1);

  function changeMonth(offset: number) {
    setMonth(new Date(month.getFullYear(), month.getMonth() + offset, 1));
  }

  function confirm() {
    const validTime = followUpTime(time);
    if (!validTime) {
      setError('Enter a time like 09:30.');
      return;
    }
    const at = localFollowUp(day, validTime);
    if (followUpTimeOf(at) !== validTime) {
      setError('This time is unavailable on that date. Choose a different time.');
      return;
    }
    if (at.getTime() <= Date.now()) {
      setError('Choose a time in the future.');
      return;
    }
    onSelect(at);
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} onDismiss={onDismiss}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.sheet} accessibilityViewIsModal>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <Text style={[styles.title, styles.inset]} accessibilityRole="header">Remind me to follow up</Text>
            <View style={[styles.monthRow, styles.inset]}>
              <AccessiblePressable accessibilityLabel="Previous month" disabled={month <= currentMonth}
                onPress={() => changeMonth(-1)} style={styles.monthButton}>
                <Text style={month <= currentMonth ? styles.disabled : styles.ink}>‹</Text>
              </AccessiblePressable>
              <Text accessibilityLiveRegion="polite" style={styles.monthText}>
                {month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
              </Text>
              <AccessiblePressable accessibilityLabel="Next month" onPress={() => changeMonth(1)} style={styles.monthButton}>
                <Text style={styles.ink}>›</Text>
              </AccessiblePressable>
            </View>
            <View style={styles.calendar}>
              {weekdays.map((letter, index) => <Text key={index} accessible={false} style={styles.weekday}>{letter}</Text>)}
              {dates.map((number) => {
                if (number < 1 || number > monthLength) return <View key={number} style={styles.cell} />;
                const date = new Date(month.getFullYear(), month.getMonth(), number);
                const selected = day.getTime() === date.getTime();
                const past = date < today;
                return (
                  <View key={number} style={styles.cell}>
                    <AccessiblePressable accessibilityLabel={date.toLocaleDateString(undefined, { dateStyle: 'full' })}
                      accessibilityState={{ selected }} disabled={past} onPress={() => { setDay(date); setError(null); }}
                      style={[styles.day, date.getTime() === today.getTime() && (neutralToday ? styles.neutralToday : styles.today), selected && styles.selected]}>
                      <Text style={[styles.ink, past && styles.disabled, selected && styles.selectedInk]}>{number}</Text>
                    </AccessiblePressable>
                  </View>
                );
              })}
            </View>
            <View style={styles.actions}>
              <FollowUpTimeOptions time={time} onChange={(value) => { setTime(value); setError(null); }} error={error} />
              <Button label="Set reminder" onPress={confirm} />
              <Button label="Cancel" variant="secondary" onPress={onClose} />
            </View>
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const useStyles = createThemedStyles((colors) => ({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  sheet: { maxHeight: '94%', backgroundColor: colors.background, borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl },
  content: { paddingTop: spacing.lg, paddingBottom: spacing.lg, gap: spacing.md },
  title: { color: colors.text, fontSize: fontSizes.xl, fontWeight: fontWeights.bold },
  inset: { marginHorizontal: spacing.lg },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  monthText: { color: colors.text, fontSize: fontSizes.md, fontWeight: fontWeights.semibold, flexShrink: 1, textAlign: 'center' },
  monthButton: { alignItems: 'center', borderWidth: 1, borderColor: colors.controlBorder, borderRadius: radii.pill },
  calendar: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.xs },
  weekday: { width: '14.2857%', textAlign: 'center', color: colors.textMuted, fontSize: fontSizes.sm },
  cell: { width: '14.2857%', minHeight: minTapTarget, alignItems: 'center', justifyContent: 'center' },
  day: { alignItems: 'center', borderRadius: radii.pill },
  neutralToday: { borderWidth: 1, borderColor: colors.controlBorder },
  today: { borderWidth: 1, borderColor: colors.accentButton },
  selected: { backgroundColor: colors.accentButton },
  selectedInk: { color: colors.textOnAccent },
  ink: { color: colors.text, fontSize: fontSizes.md, fontWeight: fontWeights.semibold },
  disabled: { color: colors.textMuted, fontSize: fontSizes.sm },
  actions: { gap: spacing.md, paddingHorizontal: spacing.lg },
}));
