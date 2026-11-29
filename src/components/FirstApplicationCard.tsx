// Gives new users a direct path to the application form and the first badge.

import { useRouter } from 'expo-router';
import { StyleSheet, Text } from 'react-native';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { colors, fontSizes, fontWeights } from '@/theme';

export function FirstApplicationCard() {
  const router = useRouter();

  return (
    <Card>
      <Text accessibilityRole="header" style={styles.title}>Start with one application</Text>
      <Text style={styles.description}>
        Already applied somewhere? Log it here. Your first application earns the First Application badge.
      </Text>
      <Button
        label="Log an application"
        onPress={() => router.push({ pathname: '/log-entry', params: { kind: 'application' } })}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { color: colors.text, fontSize: fontSizes.lg, fontWeight: fontWeights.bold },
  description: { color: colors.textMuted, fontSize: fontSizes.md },
});
