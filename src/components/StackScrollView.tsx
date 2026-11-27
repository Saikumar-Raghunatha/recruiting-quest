// Scrolls within an opaque native stack header and follows the iOS keyboard.

import { ScrollView, type ScrollViewProps } from 'react-native';

export function StackScrollView(props: ScrollViewProps) {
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
