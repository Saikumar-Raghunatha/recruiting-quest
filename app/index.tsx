// The app's entry route. For now it goes straight to the tabs; Step 2 puts the launch gate here.

import { Redirect } from 'expo-router';

export default function Index() {
  return <Redirect href="/journey" />;
}
