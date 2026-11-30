// Lets the user switch squads and open squad setup or the archive.
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Modal, ScrollView, Text, View } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { useGame } from '@/context/GameContext';
import { useSquad } from '@/context/SquadContext';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';
import { userFacingMessage } from '@/utils/userFacingError';

export function SquadSwitcher() {
  const styles = useStyles();
  const router = useRouter();
  const { profile } = useGame();
  const { squads, switchSquad, refreshMemberships } = useSquad();
  const [visible, setVisible] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = squads.find(({ id }) => id === profile?.squadId);

  async function choose(id: string) {
    setSaving(id);
    setError(null);
    try {
      if (id !== profile?.squadId) await switchSquad(id);
      setVisible(false);
    } catch (err) {
      setError(userFacingMessage(err, 'Could not switch squads. Try again.'));
    } finally {
      setSaving(null);
    }
  }

  return (
    <>
      <AccessiblePressable style={styles.trigger} accessibilityRole="button" accessibilityLabel={active ? `Switch squad. Active squad: ${active.name}` : 'Switch squad'} onPress={() => {
        setError(null);
        setVisible(true);
        void refreshMemberships();
      }}>
        <Text style={styles.link} numberOfLines={1}>{active?.name ?? 'Squads'} ▾</Text>
      </AccessiblePressable>
      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <View style={styles.overlay}>
          <Card style={styles.panel}>
            <Text accessibilityRole="header" style={styles.heading}>Your squads</Text>
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
              {squads.filter(({ archivedAt }) => !archivedAt).map(({ id, name }) => (
                <Button key={id} label={id === profile?.squadId ? `${name} · Active` : name}
                  variant="secondary" loading={saving === id} disabledReason={saving !== null ? 'Wait for the squad switch to finish.' : null}
                  onPress={() => void choose(id)} />
              ))}
            </ScrollView>
            {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
            <Button label="Create or join a squad" disabledReason={saving !== null ? 'Wait for the squad switch to finish.' : null} onPress={() => {
              setVisible(false);
              router.push('/(setup)/squad-setup');
            }} />
            <Button label="Archived squads" variant="secondary" disabledReason={saving !== null ? 'Wait for the squad switch to finish.' : null} onPress={() => {
              setVisible(false);
              router.push('/archived-squads');
            }} />
            <Button label="Close" variant="secondary" disabledReason={saving !== null ? 'Wait for the squad switch to finish.' : null} onPress={() => setVisible(false)} />
          </Card>
        </View>
      </Modal>
    </>
  );
}

const useStyles = createThemedStyles((colors) => ({
  overlay: { flex: 1, justifyContent: 'center', padding: spacing.lg, backgroundColor: colors.background },
  panel: { maxHeight: '85%' },
  list: { flexGrow: 0 },
  listContent: { gap: spacing.sm },
  heading: { color: colors.text, fontSize: fontSizes.lg, fontWeight: fontWeights.bold },
  trigger: { flexShrink: 1, alignSelf: 'flex-start' },
  link: { color: colors.text, fontSize: fontSizes.sm, fontWeight: fontWeights.semibold, paddingVertical: spacing.xs },
  error: { color: colors.danger, fontSize: fontSizes.sm },
}));
