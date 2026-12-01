// Displays the shared follow-up reminder, shortcuts, and reminder actions.
import { useRef, useState } from 'react';
import { Keyboard, Platform, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { FollowUpPickerSheet } from '@/components/FollowUpPickerSheet';
import { FollowUpStatus } from '@/components/FollowUpStatus';
import { useFollowUps } from '@/context/FollowUpContext';
import { FOLLOW_UP_SHORTCUTS, followUpLabel, localFollowUp, quickFollowUp, snoozeFollowUp } from '@/game/followUp';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';
import { parseLocalDateString } from '@/utils/dates';

export function FollowUpReminderField({ at, legacyDate, note, done, onSet, onRemove, onDone, onClearLegacy, markingDone, kind = 'coffee_chat', onRestart }: {
  at?: string;
  legacyDate?: string | null;
  note?: string | null;
  done: boolean;
  onSet: (at: Date) => void;
  onRemove: () => void;
  onDone?: () => void;
  onClearLegacy?: () => void;
  onRestart?: () => void;
  kind?: 'coffee_chat' | 'application';
  markingDone?: boolean;
}) {
  const styles = useStyles();
  const isApplication = kind === 'application';
  const { defaultTime } = useFollowUps();
  const [sheet, setSheet] = useState<'open' | 'closing' | null>(null);
  const pickedDate = useRef<Date | null>(null);
  const [snooze, setSnooze] = useState(false);
  const next = at ? new Date(at) : legacyDate
    ? localFollowUp(parseLocalDateString(legacyDate), defaultTime)
    : localFollowUp(new Date(), defaultTime, 1);

  function choose(date: Date) {
    Keyboard.dismiss();
    setSnooze(false);
    onSet(date);
  }

  function dismissSheet() {
    setSheet(null);
    const selected = pickedDate.current;
    pickedDate.current = null;
    if (selected) choose(selected);
  }

  function closeSheet(selected: Date | null) {
    pickedDate.current = selected;
    // Wait for UIKit to dismiss the sheet before presenting the permission prompt.
    if (Platform.OS === 'ios') setSheet('closing');
    else dismissSheet();
  }

  return (
    <View style={styles.field}>
      <Text style={styles.label}>Remind me to follow up</Text>
      {done ? (
        <>
          <Text style={styles.note}>{isApplication ? 'Follow-up done' : 'Thank-you sent'}</Text>
          {onRestart ? <Button label="Set another reminder" variant="secondary" onPress={onRestart} /> : null}
        </>
      ) : at ? (
        <>
          <Text style={[styles.pill, isApplication && styles.neutralPill]}>Reminder: {followUpLabel(at)}</Text>
          {note?.trim() ? <Text style={styles.note}>{note}</Text> : null}
          <View style={styles.chips}>
            <Chip label={isApplication ? 'Edit date and time' : 'Edit'} selected={false} onPress={() => { Keyboard.dismiss(); setSheet('open'); }} />
            <Chip label="Snooze" selected={snooze} onPress={() => { Keyboard.dismiss(); setSnooze(!snooze); }} />
            <Chip label="Remove reminder" selected={false} onPress={onRemove} />
          </View>
          {snooze ? (
            <View style={styles.chips}>
              <Chip label="1 day" selected={false} onPress={() => choose(snoozeFollowUp(next, 1))} />
              <Chip label="3 days" selected={false} onPress={() => choose(snoozeFollowUp(next, 3))} />
            </View>
          ) : null}
          {!onDone ? <Text style={styles.note}>Save this {isApplication ? 'application' : 'chat'} to start the reminder.</Text> : null}
          {onDone ? <Button label={isApplication ? 'Mark done' : 'Mark thank-you sent / done'} variant="secondary" loading={markingDone} onPress={onDone} /> : null}
          <FollowUpStatus allowPrompt />
        </>
      ) : (
        <>
          {legacyDate && onClearLegacy ? (
            <>
              <Text style={styles.note}>Previous follow-up date: {parseLocalDateString(legacyDate).toLocaleDateString(undefined, { dateStyle: 'medium' })}</Text>
              <Button label="Clear previous date" variant="secondary" onPress={onClearLegacy} />
            </>
          ) : null}
          <View style={styles.chips}>
            {FOLLOW_UP_SHORTCUTS.filter(({ days }) => !isApplication || days !== 1).map(({ label, days }) => (
              <Chip key={days} label={label} selected={false} onPress={() => choose(quickFollowUp(days, defaultTime))} />
            ))}
          </View>
          <Button label="Choose date and time" variant="secondary" onPress={() => { Keyboard.dismiss(); setSheet('open'); }} />
        </>
      )}
      {sheet ? (
        <FollowUpPickerSheet initial={next} neutralToday={isApplication} visible={sheet === 'open'} onClose={() => closeSheet(null)}
          onDismiss={dismissSheet} onSelect={closeSheet} />
      ) : null}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  field: { gap: spacing.sm },
  label: { color: colors.text, fontSize: fontSizes.md, fontWeight: fontWeights.semibold },
  note: { color: colors.textMuted, fontSize: fontSizes.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  neutralPill: { borderColor: colors.controlBorder },
  pill: {
    alignSelf: 'flex-start', color: colors.text, backgroundColor: colors.surfaceAlt,
    borderRadius: radii.pill, borderColor: colors.accentButton, borderWidth: 1,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.md,
    fontSize: fontSizes.md, fontWeight: fontWeights.semibold,
  },
}));
