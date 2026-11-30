// Gives new users a direct path to the application form and the first badge.

import { useRouter } from 'expo-router';
import { Text } from 'react-native';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { fontSizes, fontWeights } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

export function FirstApplicationCard() {
  const styles = useStyles();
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

const useStyles = createThemedStyles((colors) => ({
  title: { color: colors.text, fontSize: fontSizes.lg, fontWeight: fontWeights.bold },
  description: { color: colors.textMuted, fontSize: fontSizes.md },
}));
