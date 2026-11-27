// Displays one labeled dashboard metric.

import { StyleSheet, Text } from 'react-native';

import { Card } from '@/components/Card';
import { colors, fontSizes, fontWeights, spacing } from '@/theme';

export function StatTile({ label, value }: { label: string; value: number | string }) {
  return (
    <Card style={styles.tile}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, gap: spacing.sm },
  label: { color: colors.textMuted, fontSize: fontSizes.sm },
  value: { color: colors.text, fontSize: fontSizes.xxl, fontWeight: fontWeights.bold },
});
