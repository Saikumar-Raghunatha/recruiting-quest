// The app's entry route. The launch gate in app/_layout.tsx redirects away from here as
// soon as it knows where the user belongs; this spinner is only visible for a moment.

import { ActivityIndicator, View } from 'react-native';

import { createThemedStyles, useAppTheme } from '@/theme/ThemeProvider';

export default function Index() {
  const styles = useStyles();
  const { colors } = useAppTheme();
  return (
    <View style={styles.container}>
      <ActivityIndicator color={colors.textMuted} size="large" />
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
}));
