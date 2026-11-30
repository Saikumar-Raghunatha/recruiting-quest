// The bottom tab bar: Journey, Log, Squad, Stats, Me, with burnt orange on the active tab.

import { Ionicons } from '@expo/vector-icons';
import { Tabs, type BottomTabBarButtonProps } from 'expo-router/js-tabs';
import { Platform } from 'react-native';

import { AccessiblePressable } from '@/components/AccessiblePressable';

import { fontSizes, fontWeights, minTapTarget, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/theme/ThemeProvider';

/** One icon factory per tab, so each screen below stays a single line. */
function tabIcon(name: keyof typeof Ionicons.glyphMap, colors: ThemeColors) {
  return ({ focused }: { focused: boolean }) => (
    <Ionicons name={name} size={24} color={focused ? colors.accentSoft : colors.textFaint} />
  );
}

function nativeTabButton(props: BottomTabBarButtonProps) {
  return (
    <AccessiblePressable
      accessibilityLabel={props['aria-label']}
      accessibilityState={{ selected: props['aria-selected'] === true }}
      accessibilityLargeContentTitle={props.accessibilityLargeContentTitle}
      accessibilityShowsLargeContentViewer={props.accessibilityShowsLargeContentViewer}
      accessibilityRole={Platform.OS === 'ios' ? 'button' : 'tab'}
      onPress={props.onPress}
      onLongPress={props.onLongPress}
      testID={props.testID}
      style={props.style}>
      {props.children}
    </AccessiblePressable>
  );
}

export default function TabsLayout() {
  const { colors } = useAppTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarItemStyle: { minHeight: minTapTarget, minWidth: minTapTarget },
        ...(Platform.OS !== 'web' ? { tabBarButton: nativeTabButton } : {}),
        tabBarActiveTintColor: colors.accentSoft,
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
      <Tabs.Screen name="journey" options={{ title: 'Journey', tabBarIcon: tabIcon('map', colors) }} />
      <Tabs.Screen name="log" options={{ title: 'Log', tabBarIcon: tabIcon('list', colors) }} />
      <Tabs.Screen name="squad" options={{ title: 'Squad', tabBarIcon: tabIcon('people', colors) }} />
      <Tabs.Screen name="stats" options={{ title: 'Stats', tabBarIcon: tabIcon('stats-chart', colors) }} />
      <Tabs.Screen name="me" options={{ title: 'Me', tabBarIcon: tabIcon('person-circle', colors) }} />
    </Tabs>
  );
}
