// One stage "island" on the Journey map: its name/icon header and its mission nodes
// (docs/03 #6). Dimmed when every mission in it is still locked.

import { Text, View } from 'react-native';

import { MissionNode } from '@/components/MissionNode';
import { MOCK_INTERVIEW_REQUIRED } from '@/game/interview';
import type { Stage } from '@/game/catalog';
import { getMissionTitle } from '@/game/missionCopy';
import type { UserMission } from '@/repo/missionsRepo';
import { fontSizes, fontWeights, radii, spacing } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

type Props = {
  stage: Stage;
  missions: UserMission[];
  aiEnabled: boolean;
  lockedReason: string;
  onPressMission: (missionId: string) => void;
};

export function StageIsland({ stage, missions, aiEnabled, lockedReason, onPressMission }: Props) {
  const styles = useStyles();
  const isStageLocked = missions.length > 0 && missions.every((mission) => mission.status === 'locked');

  return (
    <View style={[styles.island, isStageLocked && styles.islandLocked]}>
      <View style={styles.header}>
        <Text style={styles.icon}>{stage.icon}</Text>
        <Text style={[styles.name, isStageLocked && styles.nameLocked]}>
          Stage {stage.id} · {stage.name}
        </Text>
      </View>

      <View style={styles.nodes}>
        {isStageLocked ? <Text style={styles.lockedReason}>{lockedReason}</Text> : null}
        {missions.map((mission) => {
          const needsMock = mission.templateKey === 'S4_REAL_INTERVIEW' && mission.status === 'locked';
          const node = (
            <MissionNode
              key={mission.id}
              title={getMissionTitle(mission, aiEnabled)}
              status={mission.status}
              lockedReason={needsMock ? MOCK_INTERVIEW_REQUIRED : lockedReason}
              onPress={() => onPressMission(mission.id)}
            />
          );
          return needsMock ? (
            <View key={mission.id} style={styles.nodes}>
              {node}
              <Text style={styles.lockedReason}>{MOCK_INTERVIEW_REQUIRED}</Text>
            </View>
          ) : node;
        })}
      </View>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  island: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.xl,
    gap: spacing.md,
  },
  islandLocked: {
    backgroundColor: colors.disabledSurface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  icon: {
    fontSize: fontSizes.xl,
  },
  name: {
    flex: 1,
    color: colors.text,
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.bold,
  },
  nameLocked: {
    color: colors.disabledText,
  },
  lockedReason: { color: colors.disabledText, fontSize: fontSizes.sm },
  nodes: {
    gap: spacing.sm,
  },
}));

export default StageIsland;
