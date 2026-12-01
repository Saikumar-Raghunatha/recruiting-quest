// Scrolls within an opaque native stack header and follows the iOS keyboard.

import type { ComponentPropsWithRef } from 'react';
import { ScrollView } from 'react-native';

export function StackScrollView(props: ComponentPropsWithRef<typeof ScrollView>) {
  return (
    <ScrollView
      automaticallyAdjustContentInsets={false}
      contentInsetAdjustmentBehavior="never"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      {...props}
    />
  );
}
