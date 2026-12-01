// Offers preset and custom local times for reminders and notification settings.
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { TextField } from '@/components/TextField';
import { FOLLOW_UP_TIMES, followUpTimeLabel } from '@/game/followUp';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

export function FollowUpTimeOptions({ time, onChange, error }: {
  time: string;
  onChange: (time: string) => void;
  error?: string | null;
}) {
  const styles = useStyles();
  const [custom, setCustom] = useState(() => !FOLLOW_UP_TIMES.some((preset) => preset.time === time));
  return (
    <View style={styles.group}>
      <Text style={styles.label}>Time</Text>
      <View style={styles.chips}>
        {FOLLOW_UP_TIMES.map((preset) => (
          <Chip key={preset.time} label={`${preset.label} · ${followUpTimeLabel(preset.time)}`}
            selected={!custom && time === preset.time} onPress={() => { setCustom(false); onChange(preset.time); }} />
        ))}
        <Chip label="Custom time" selected={custom} onPress={() => setCustom(true)} />
      </View>
      {custom ? (
        <TextField label="Custom time (24-hour format)" value={time} onChangeText={onChange}
          placeholder="09:30" keyboardType="numbers-and-punctuation" maxLength={5} error={error} />
      ) : error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  group: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  label: { color: colors.text, fontSize: fontSizes.md, fontWeight: fontWeights.semibold },
  error: { color: colors.danger, fontSize: fontSizes.sm },
}));
