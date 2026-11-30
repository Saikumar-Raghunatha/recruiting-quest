// Shows the optional squad size limit and its input when enabled.

import { Switch, Text, View } from 'react-native';

import { TextField } from '@/components/TextField';
import { fontSizes, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';

type Props = {
  value: string | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
};

export function SquadSizeField({ value, onChange, disabled }: Props) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  return (
    <>
      <View style={styles.row}>
        <Text style={styles.label}>Limit squad size</Text>
        <Switch
          accessibilityLabel="Limit squad size"
          value={value !== null}
          onValueChange={(enabled) => onChange(enabled ? '' : null)}
          disabled={disabled}
          trackColor={{ false: colors.surfaceAlt, true: colors.accent }}
        />
      </View>
      {value !== null ? (
        <TextField
          accessibilityLabel="Max squad size"
          label="Max squad size"
          keyboardType="number-pad"
          value={value}
          editable={!disabled}
          onChangeText={onChange}
        />
      ) : null}
    </>
  );
}

const useStyles = createThemedStyles((colors) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  label: {
    color: colors.text,
    fontSize: fontSizes.sm,
  },
}));
