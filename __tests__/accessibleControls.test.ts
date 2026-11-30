// Checks the names, states, and explanations sent to the native controls.
import { createElement, type ReactNode } from 'react';

jest.doMock('@/theme/ThemeProvider', () => {
  const { colorsByScheme } = jest.requireActual<typeof import('@/theme')>('@/theme');
  return {
    useAppTheme: () => ({ colors: colorsByScheme.light, scheme: 'light' }),
    createThemedStyles: (create: (colors: typeof colorsByScheme.light) => object) => () => create(colorsByScheme.light),
  };
});

jest.doMock('react-native', () => {
  const { createElement: element } = jest.requireActual<typeof import('react')>('react');
  type NativeProps = {
    children?: ReactNode;
    accessibilityRole?: string;
    accessibilityLabel?: string;
    accessibilityHint?: string;
    accessibilityState?: { checked?: boolean; disabled?: boolean; busy?: boolean };
    disabled?: boolean;
    editable?: boolean;
  };
  return {
    StyleSheet: { hairlineWidth: 1 },
    View: ({ children }: NativeProps) => element('div', null, children),
    Text: ({ children }: NativeProps) => element('span', null, children),
    Switch: () => null,
    ActivityIndicator: () => null,
    Pressable: ({ children, accessibilityRole, accessibilityLabel, accessibilityHint, accessibilityState, disabled }: NativeProps) =>
      element('button', {
        role: accessibilityRole, 'aria-label': accessibilityLabel, title: accessibilityHint,
        'aria-checked': accessibilityState?.checked, 'aria-busy': accessibilityState?.busy, disabled,
      }, children),
    TextInput: ({ accessibilityLabel, accessibilityHint, editable }: NativeProps) =>
      element('input', { 'aria-label': accessibilityLabel, title: accessibilityHint, disabled: !editable }),
  };
});

const { AccessibleSwitch } = jest.requireActual<typeof import('@/components/AccessibleSwitch')>('@/components/AccessibleSwitch');
const { Button } = jest.requireActual<typeof import('@/components/Button')>('@/components/Button');
const { TextField } = jest.requireActual<typeof import('@/components/TextField')>('@/components/TextField');

const { renderToStaticMarkup: render } = jest.requireActual<{
  renderToStaticMarkup: (node: ReactNode) => string;
}>('react-dom/server.node');

it('keeps a blocked button named, disabled, and visibly explained', () => {
  const output = render(createElement(Button, {
    label: 'Approve', disabledReason: 'Complete each checklist item.', onPress: jest.fn(),
  }));
  expect(output).toContain('aria-label="Approve"');
  expect(output).toContain('disabled=""');
  expect(output).toContain('title="Complete each checklist item."');
  expect(output).toContain('<span>Complete each checklist item.</span>');
});

it('keeps the action name and announces busy state while saving', () => {
  const output = render(createElement(Button, { label: 'Save', loading: true, onPress: jest.fn() }));
  expect(output).toContain('aria-label="Save"');
  expect(output).toContain('aria-busy="true"');
  expect(output).toContain('<span>Save</span>');
});

it('uses the visible field label as the accessible name and exposes its error', () => {
  const output = render(createElement(TextField, { label: 'Email', error: 'Enter your email.' }));
  expect(output).toContain('aria-label="Email"');
  expect(output).toContain('title="Enter your email."');
});

it('announces the setting switch and its checked state as one control', () => {
  const output = render(createElement(AccessibleSwitch, { label: 'Limit squad size', value: true, onValueChange: jest.fn() }));
  expect(output).toContain('role="switch"');
  expect(output).toContain('aria-label="Limit squad size"');
  expect(output).toContain('aria-checked="true"');
});
