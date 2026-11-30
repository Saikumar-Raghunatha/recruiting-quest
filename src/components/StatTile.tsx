// Displays one labeled dashboard metric.

import { Text } from 'react-native';

import { Card } from '@/components/Card';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

export function StatTile({ label, value }: { label: string; value: number | string }) {
  const styles = useStyles();
  return (
    <Card style={styles.tile}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </Card>
  );
}

const useStyles = createThemedStyles((colors) => ({
  tile: { flex: 1, gap: spacing.sm },
  label: { color: colors.textMuted, fontSize: fontSizes.sm },
  value: { color: colors.text, fontSize: fontSizes.xxl, fontWeight: fontWeights.bold },
}));
