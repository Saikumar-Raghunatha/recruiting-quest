// Explains device notification state and gives a direct recovery action.
import { Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { useFollowUps } from '@/context/FollowUpContext';
import { fontSizes, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

export function FollowUpStatus({ allowPrompt = false }: { allowPrompt?: boolean }) {
  const styles = useStyles();
  const { enabled, permission, error, askPermission, openSettings, refreshNotifications } = useFollowUps();
  if (error) return (
    <View style={styles.group}>
      <Text accessibilityLiveRegion="polite" style={styles.note}>{error}</Text>
      <Button label="Retry notifications" variant="secondary" onPress={refreshNotifications} />
    </View>
  );
  if (!enabled) return <Text style={styles.note}>Phone alerts and Journey nudges are off. Reminders still appear in Log.</Text>;
  if (permission === 'unavailable') return <Text style={styles.note}>Reminders appear in Log on this device.</Text>;
  if (permission === 'denied') return (
    <View style={styles.group}>
      <Text accessibilityLiveRegion="polite" style={styles.note}>Notifications are blocked. You can still see your reminders in Log.</Text>
      <Button label="Open settings" variant="secondary" onPress={() => void openSettings()} />
    </View>
  );
  if (permission === 'ask' && allowPrompt) return (
    <View style={styles.group}>
      <Text style={styles.note}>Allow notifications to get a phone alert for this reminder.</Text>
      <Button label="Enable phone alerts" variant="secondary" onPress={() => void askPermission()} />
    </View>
  );
  return null;
}

const useStyles = createThemedStyles((colors) => ({
  group: { gap: spacing.sm },
  note: { color: colors.textMuted, fontSize: fontSizes.sm },
}));
