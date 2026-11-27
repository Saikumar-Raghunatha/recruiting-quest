// Mission detail (docs/03 #11): title, stage, difficulty stars, XP reward, description,
// tip, and the evidence section. 'link' and 'log_count' work this step — 'approval' shows a
// placeholder until Step 7. No XP is awarded yet (Step 6).

import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { TextField } from '@/components/TextField';
import { useGame } from '@/context/GameContext';
import { getMissionTemplate, getStage } from '@/game/catalog';
import { validateLink } from '@/game/links';
import { type UserMission } from '@/repo/missionsRepo';
import { colors, fontSizes, fontWeights, radii, spacing } from '@/theme';

function difficultyStars(difficulty: number): string {
  return '★'.repeat(difficulty) + '☆'.repeat(3 - difficulty);
}

const LOG_KIND_LABEL: Record<string, string> = {
  application: 'application',
  coffee_chat: 'coffee chat',
  interview: 'interview',
  offer: 'offer',
};

export default function MissionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const {
    missions,
    isLoading: isMissionsLoading,
    error: missionsError,
    refreshMissions,
    completeLinkMission,
    getLogCountProgress,
  } = useGame();

  const mission: UserMission | undefined = missions.find((candidate) => candidate.id === id);

  const [url, setUrl] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [progress, setProgress] = useState<number | null>(null);
  const [progressError, setProgressError] = useState<string | null>(null);

  // Refetch missions every time this screen gains focus — returning from the log-entry
  // modal (which can auto-complete this mission) is the main reason to.
  useFocusEffect(
    useCallback(() => {
      refreshMissions();
    }, [refreshMissions]),
  );

  useEffect(() => {
    if (!mission || mission.evidenceType !== 'log_count') {
      setProgress(null);
      return;
    }

    let isCurrent = true;
    getLogCountProgress(mission)
      .then((count) => {
        if (isCurrent) setProgress(count);
      })
      .catch((err) => {
        if (isCurrent) setProgressError(err instanceof Error ? err.message : 'Something went wrong.');
      });

    return () => {
      isCurrent = false;
    };
  }, [mission, getLogCountProgress]);

  async function handleSubmitLink() {
    if (!mission) return;
    setLinkError(null);

    const validation = validateLink(mission.templateKey, url.trim());
    if (!validation.ok) {
      setLinkError(validation.message);
      return;
    }

    setIsSubmitting(true);
    try {
      await completeLinkMission(mission, url.trim());
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleAddLogEntry() {
    if (!mission?.logKind) return;
    router.push({ pathname: '/log-entry', params: { kind: mission.logKind } });
  }

  if (isMissionsLoading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <ActivityIndicator color={colors.accent} style={styles.spinner} />
      </SafeAreaView>
    );
  }

  if (missionsError || !mission) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Text style={styles.error}>{missionsError ?? 'Mission not found.'}</Text>
      </SafeAreaView>
    );
  }

  const template = getMissionTemplate(mission.templateKey);
  const stage = getStage(mission.stage);
  // Shown title/tip is the rule-based text until Step 9 adds the AI toggle that gates
  // ai_title/ai_tip (docs/04 §7); they're always null before then, so this is equivalent.
  const displayTitle = mission.aiTitle ?? mission.title;
  const displayTip = mission.aiTip ?? template?.builtInTip ?? '';
  const logKindLabel = mission.logKind ? LOG_KIND_LABEL[mission.logKind] : '';

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>{displayTitle}</Text>

        <View style={styles.metaRow}>
          {stage ? (
            <Text style={styles.meta}>
              {stage.icon} Stage {stage.id} · {stage.name}
            </Text>
          ) : null}
          <Text style={styles.meta}>{difficultyStars(mission.difficulty)}</Text>
          {template ? <Text style={styles.xp}>+{template.xp} XP</Text> : null}
        </View>

        <Text style={styles.description}>{mission.description}</Text>

        {displayTip ? (
          <View style={styles.tipBox}>
            <Text style={styles.tipLabel}>Tip</Text>
            <Text style={styles.tip}>{displayTip}</Text>
          </View>
        ) : null}

        <View style={styles.evidenceSection}>
          <Text style={styles.sectionLabel}>Evidence</Text>

          {mission.evidenceType === 'link' ? (
            mission.status === 'completed' ? (
              <Text style={styles.completed}>✅ Completed</Text>
            ) : mission.status === 'locked' ? (
              <Text style={styles.locked}>🔒 Locked — finish earlier missions to unlock this one.</Text>
            ) : (
              <>
                <TextField
                  label="Link"
                  value={url}
                  onChangeText={setUrl}
                  placeholder="https://..."
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  error={linkError}
                />
                <Button label="Submit" onPress={handleSubmitLink} loading={isSubmitting} />
              </>
            )
          ) : mission.evidenceType === 'log_count' ? (
            mission.status === 'completed' ? (
              <Text style={styles.completed}>✅ Completed</Text>
            ) : mission.status === 'locked' ? (
              <Text style={styles.locked}>🔒 Locked — finish earlier missions to unlock this one.</Text>
            ) : (
              <>
                <Text style={styles.progress}>
                  {progressError ? progressError : `${progress ?? '…'} / ${mission.targetCount}`}
                </Text>
                <Button label={`Add ${logKindLabel}`} variant="secondary" onPress={handleAddLogEntry} />
              </>
            )
          ) : (
            <Text style={styles.placeholder}>Coming in a later step.</Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  spinner: {
    flex: 1,
  },
  content: {
    gap: spacing.lg,
    padding: spacing.xl,
  },
  title: {
    color: colors.text,
    fontSize: fontSizes.xxl,
    fontWeight: fontWeights.bold,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flexWrap: 'wrap',
  },
  meta: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
  },
  xp: {
    color: colors.accentSoft,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
  },
  description: {
    color: colors.text,
    fontSize: fontSizes.md,
    lineHeight: 22,
  },
  tipBox: {
    backgroundColor: colors.accentWash,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accent,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  tipLabel: {
    color: colors.accentSoft,
    fontSize: fontSizes.xs,
    fontWeight: fontWeights.semibold,
  },
  tip: {
    color: colors.text,
    fontSize: fontSizes.sm,
  },
  evidenceSection: {
    gap: spacing.md,
  },
  sectionLabel: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.medium,
  },
  completed: {
    color: colors.success,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.semibold,
  },
  locked: {
    color: colors.textFaint,
    fontSize: fontSizes.sm,
  },
  progress: {
    color: colors.text,
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.semibold,
  },
  placeholder: {
    color: colors.textMuted,
    fontSize: fontSizes.sm,
    fontStyle: 'italic',
  },
  error: {
    color: colors.danger,
    fontSize: fontSizes.md,
    padding: spacing.xl,
  },
});
