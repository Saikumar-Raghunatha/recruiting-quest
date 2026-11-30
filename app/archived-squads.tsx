// Read-only snapshots of squads the signed-in user archived.
import { useState } from 'react';
import { ScrollView, Text } from 'react-native';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { useSquad } from '@/context/SquadContext';
import { getMissionTemplate } from '@/game/catalog';
import { fontSizes, fontWeights, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';
import { userFacingMessage } from '@/utils/userFacingError';

export default function ArchivedSquadsScreen() {
  const styles = useStyles();
  const { squads, viewArchive } = useSquad();
  const [archive, setArchive] = useState<Awaited<ReturnType<typeof viewArchive>>>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const archived = squads.filter(({ archivedAt }) => archivedAt !== null);

  async function openArchive(id: string) {
    setLoading(id);
    setError(null);
    try {
      const result = await viewArchive(id);
      if (!result) throw new Error('Archive unavailable');
      setArchive(result);
    } catch (err) {
      setError(userFacingMessage(err, 'Could not open the archive. Try again.'));
    } finally {
      setLoading(null);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {archived.length === 0 ? <Text style={styles.body}>You have no archived squads.</Text> : null}
      {archived.map(({ id, name }) => (
        <Button key={id} label={name} variant="secondary" disabledReason={loading !== null ? 'Wait for the archive to open.' : null}
          loading={loading === id} onPress={() => void openArchive(id)} />
      ))}
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      {archive ? (
        <Card>
          <Text accessibilityRole="header" style={styles.heading}>{archive.squad.name}</Text>
          <Text style={styles.body}>Archived {new Date(archive.squad.archivedAt!).toLocaleDateString()}</Text>
          <Text style={styles.body}>Weekly goal at archive: {archive.squad.archiveSummary?.goal ?? archive.squad.weeklyRaidTarget}</Text>
          {archive.squad.archiveSummary?.members.map(({ id, name, applications }) => (
            <Text key={id} style={styles.body}>{name?.trim() || 'Squad member'} · {applications} applications</Text>
          ))}
          {archive.missions.map(({ templateKey, completions }) => (
            <Text key={templateKey} style={styles.body}>{getMissionTemplate(templateKey)?.title ?? templateKey} · {completions} completions</Text>
          ))}
        </Card>
      ) : null}
    </ScrollView>
  );
}

const useStyles = createThemedStyles((colors) => ({
  content: { padding: spacing.lg, gap: spacing.md },
  heading: { color: colors.text, fontSize: fontSizes.lg, fontWeight: fontWeights.bold },
  body: { color: colors.textMuted, fontSize: fontSizes.md },
  error: { color: colors.danger, fontSize: fontSizes.sm },
}));
