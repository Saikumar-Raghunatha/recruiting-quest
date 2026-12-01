// Shows matching log entries and asks the owner to confirm every merge or deletion.
import { useRef, useState } from 'react';
import { Alert, Modal, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { keepMostComplete, runWithSaveLock } from '@/game/logDuplicates';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';
import { userFacingMessage } from '@/utils/userFacingError';

export type DuplicateReviewGroup = {
  id: string;
  kind: 'coffee_chat' | 'application';
  title: string;
  entries: { id: string; date: string; detail: string; fields: readonly unknown[] }[];
};

function confirm(title: string, message: string, action: string) {
  return new Promise<boolean>((resolve) => {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: action, style: 'destructive', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

export function DuplicateLogReview({ groups, onClose, onDelete, onMerge }: {
  groups: DuplicateReviewGroup[];
  onClose: () => void;
  onDelete: (kind: DuplicateReviewGroup['kind'], id: string) => Promise<void>;
  onMerge: (kind: DuplicateReviewGroup['kind'], keeper: string, removed: string[]) => Promise<void>;
}) {
  const styles = useStyles();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    await runWithSaveLock(lock, async () => {
      setBusy(true);
      setError(null);
      try {
        await action();
      } catch (err) {
        setError(userFacingMessage(err, 'Could not update these entries. Try again.'));
      } finally {
        setBusy(false);
      }
    });
  }

  return (
    <Modal animationType="slide" onRequestClose={() => { if (!lock.current) onClose(); }}>
      <SafeAreaView style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content}>
          <Text accessibilityRole="header" style={styles.title}>Review duplicate entries</Text>
          <Text style={styles.body}>Merge entries to keep the most complete one, or delete an entry you no longer need.</Text>
          {groups.length === 0 ? <Text style={styles.body}>No matching entries left to review.</Text> : null}
          {groups.map(({ id, title, kind, entries }) => {
            const [first, ...remaining] = entries;
            const keeper = keepMostComplete([first, ...remaining]);
            const removed = entries.filter((entry) => entry.id !== keeper.id).map((entry) => entry.id);
            const disabled = busy ? 'Finish the current change first.' : null;
            return (
              <Card key={id}>
                <Text accessibilityRole="header" style={styles.groupTitle}>{title}</Text>
                {entries.map((entry) => (
                  <View key={entry.id} style={styles.entry}>
                    <Text style={styles.body}>{entry.date}{entry.id === keeper.id ? ' · Keep on merge' : ''}</Text>
                    {entry.detail ? <Text numberOfLines={2} style={styles.body}>{entry.detail}</Text> : null}
                    <Button label="Delete entry" accessibilityLabel={`Delete ${title}, ${entry.date}`} variant="secondary"
                      disabledReason={disabled} onPress={() => void run(async () => {
                        if (await confirm('Delete this entry?', `${title}, ${entry.date}.`, 'Delete')) await onDelete(kind, entry.id);
                      })} />
                  </View>
                ))}
                <Button label="Merge entries" disabledReason={disabled} onPress={() => void run(async () => {
                  if (await confirm('Merge these entries?', `Keep the ${keeper.date} entry, fill its empty fields, and remove the other entries. The earliest pending reminder is kept.`, 'Merge')) {
                    await onMerge(kind, keeper.id, removed);
                  }
                })} />
              </Card>
            );
          })}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <Button label="Done" variant="secondary" disabledReason={busy ? 'Finish the current change first.' : null} onPress={onClose} />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const useStyles = createThemedStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.xl, gap: spacing.lg },
  title: { color: colors.text, fontSize: fontSizes.xxl, fontWeight: fontWeights.bold },
  groupTitle: { color: colors.text, fontSize: fontSizes.lg, fontWeight: fontWeights.semibold },
  body: { color: colors.textMuted, fontSize: fontSizes.md },
  error: { color: colors.danger, fontSize: fontSizes.md },
  entry: { gap: spacing.sm },
}));
