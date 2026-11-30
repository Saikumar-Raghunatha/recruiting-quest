// Makes the full labeled toggle row a focusable touch target.

import { Switch, Text, View } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';

type Props = {
  label: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabledReason?: string | null;
};

export function AccessibleSwitch({ label, value, onValueChange, disabledReason }: Props) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const disabled = Boolean(disabledReason);
  return (
    <>
      <AccessiblePressable
        accessibilityRole="switch"
        accessibilityLabel={label}
        accessibilityHint={disabledReason ?? undefined}
        accessibilityState={{ checked: value }}
        disabled={disabled}
        onPress={() => onValueChange(!value)}
        style={styles.row}>
        <Text style={styles.label}>{label}</Text>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Switch
            value={value}
            accessible={false}
            disabled={disabled}
            trackColor={{ false: colors.disabledBorder, true: colors.textMuted }}
            thumbColor={value ? colors.background : colors.text}
          />
        </View>
      </AccessiblePressable>
      {disabledReason ? <Text style={styles.helper}>{disabledReason}</Text> : null}
    </>
  );
}

const useStyles = createThemedStyles((colors) => ({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  label: { flex: 1, color: colors.text, fontSize: fontSizes.md, fontWeight: fontWeights.semibold },
  helper: { color: colors.textMuted, fontSize: fontSizes.sm },
}));
