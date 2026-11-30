// Verifies appearance helpers, palette parity, and the active release theme.
import { createElement, type ReactNode } from 'react';

import { colorsByScheme } from '@/theme';
import { AppThemeProvider, useAppTheme } from '@/theme/ThemeProvider';
import { readThemePreference, resolveColorScheme } from '@/theme/preference';

jest.mock('expo-font', () => ({ useFonts: () => [false] }));
jest.mock('expo-system-ui', () => ({ setBackgroundColorAsync: jest.fn() }));

const { renderToStaticMarkup } = jest.requireActual<{
  renderToStaticMarkup: (node: ReactNode) => string;
}>('react-dom/server.node');

function readFromFreshProvider() {
  let theme: ReturnType<typeof useAppTheme> | undefined;
  function Probe() {
    theme = useAppTheme();
    return null;
  }
  renderToStaticMarkup(createElement(AppThemeProvider, { children: createElement(Probe) }));
  if (!theme) throw new Error('The appearance provider did not render its child.');
  return theme;
}

describe('appearance preference', () => {
  it.each(['light', 'dark', 'system'] as const)('restores %s from storage', (preference) => {
    expect(readThemePreference(preference)).toBe(preference);
  });

  it.each([null, '', 'unrecognized'])('defaults to System for %j', (stored) => {
    expect(readThemePreference(stored)).toBe('system');
  });

  it('updates with the device in System mode', () => {
    expect(resolveColorScheme('system', 'light')).toBe('light');
    expect(resolveColorScheme('system', 'dark')).toBe('dark');
    expect(resolveColorScheme('system', null)).toBe('dark');
  });

  it('uses explicit Light or Dark regardless of the device theme', () => {
    expect(resolveColorScheme('light', 'dark')).toBe('light');
    expect(resolveColorScheme('dark', 'light')).toBe('dark');
  });

  it('exposes the same semantic tokens for both palettes', () => {
    expect(Object.keys(colorsByScheme.light).sort()).toEqual(Object.keys(colorsByScheme.dark).sort());
    expect(colorsByScheme.light.background).not.toEqual(colorsByScheme.dark.background);
    expect(colorsByScheme.light.accent).toBe('#D9641E');
    expect(colorsByScheme.dark.accent).toBe('#F08A3C');
  });
});

it('starts in dark mode while keeping light tokens available', () => {
  expect(readFromFreshProvider()).toMatchObject({ scheme: 'dark', colors: colorsByScheme.dark });
});
