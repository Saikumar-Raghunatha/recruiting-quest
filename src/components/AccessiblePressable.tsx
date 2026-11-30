// Shared touch target, button semantics, and visible keyboard focus for tappable controls.

import { useState } from 'react';
import { Pressable, type PressableProps } from 'react-native';

import { minTapTarget } from '@/theme';
import { createThemedStyles } from '@/theme/ThemeProvider';

export function AccessiblePressable({
  style, accessibilityRole = 'button', accessibilityState, disabled, onFocus, onBlur, ...props
}: PressableProps) {
  const styles = useStyles();
  const [focused, setFocused] = useState(false);

  return (
    <Pressable
      {...props}
      accessibilityRole={accessibilityRole}
      accessibilityState={{ ...accessibilityState, disabled: disabled ?? accessibilityState?.disabled }}
      disabled={disabled}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      style={(state) => [
        styles.target,
        typeof style === 'function' ? style(state) : style,
        focused && !disabled && styles.focus,
      ]}
    />
  );
}

const useStyles = createThemedStyles((colors) => ({
  target: { minHeight: minTapTarget, minWidth: minTapTarget, justifyContent: 'center' },
  focus: { outlineColor: colors.focus, outlineWidth: 2, outlineStyle: 'solid', outlineOffset: 2 },
}));
