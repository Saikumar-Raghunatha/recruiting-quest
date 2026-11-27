// The app's entry route. The launch gate in app/_layout.tsx redirects away from here as
// soon as it knows where the user belongs; this spinner is only visible for a moment.

import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { colors } from '@/theme';

export default function Index() {
  return (
    <View style={styles.container}>
      <ActivityIndicator color={colors.accent} size="large" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
});
