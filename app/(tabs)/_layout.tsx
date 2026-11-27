// The bottom tab bar: Journey, Log, Squad, Stats, Me, with burnt orange on the active tab.

import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router/js-tabs';

import { colors, fontSizes, fontWeights } from '@/theme';

/** One icon factory per tab, so each screen below stays a single line. */
function tabIcon(name: keyof typeof Ionicons.glyphMap) {
  return ({ focused }: { focused: boolean }) => (
    <Ionicons name={name} size={24} color={focused ? colors.accent : colors.textFaint} />
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textFaint,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
        tabBarLabelStyle: {
          fontSize: fontSizes.xs,
          fontWeight: fontWeights.semibold,
        },
        sceneStyle: { backgroundColor: colors.background },
      }}>
      <Tabs.Screen name="journey" options={{ title: 'Journey', tabBarIcon: tabIcon('map') }} />
      <Tabs.Screen name="log" options={{ title: 'Log', tabBarIcon: tabIcon('list') }} />
      <Tabs.Screen name="squad" options={{ title: 'Squad', tabBarIcon: tabIcon('people') }} />
      <Tabs.Screen name="stats" options={{ title: 'Stats', tabBarIcon: tabIcon('stats-chart') }} />
      <Tabs.Screen name="me" options={{ title: 'Me', tabBarIcon: tabIcon('person-circle') }} />
    </Tabs>
  );
}
