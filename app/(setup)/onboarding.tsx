// Onboarding: display name, target role, target date, hours per week. Still a placeholder
// (the real form is Step 3) but with a working sign-out button, since docs/08 Step 2's phone
// checks require testing "Log out -> back to Welcome" and there's no Settings screen yet.

import { View } from 'react-native';

import { Button } from '@/components/Button';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';
import { useAuth } from '@/context/AuthContext';
import { spacing } from '@/theme';

export default function OnboardingScreen() {
  const { signOut } = useAuth();

  return (
    <View style={{ flex: 1 }}>
      <PlaceholderScreen name="Onboarding" route="app/(setup)/onboarding.tsx" comingIn="Step 3" />
      <View style={{ padding: spacing.xl }}>
        <Button label="Log out" variant="secondary" onPress={signOut} />
      </View>
    </View>
  );
}
