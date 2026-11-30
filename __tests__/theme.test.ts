// Verifies appearance helpers, palette parity, and the active release theme.
import storage from 'expo-sqlite/kv-store';
import { createElement, type ReactNode } from 'react';

import { colorsByScheme } from '@/theme';
import { AppThemeProvider, useAppTheme } from '@/theme/ThemeProvider';
import { appearanceStorageKey, readThemePreference, resolveColorScheme } from '@/theme/preference';

jest.mock('expo-sqlite/kv-store', () => ({
  __esModule: true,
  default: { getItemSync: jest.fn(), setItemSync: jest.fn() },
}));
jest.mock('expo-font', () => ({ useFonts: () => [false] }));
jest.mock('expo-system-ui', () => ({ setBackgroundColorAsync: jest.fn() }));

const { renderToStaticMarkup } = jest.requireActual<{
  renderToStaticMarkup: (node: ReactNode) => string;
}>('react-dom/server.node');

function readFromFreshProvider(userId?: string) {
  let theme: ReturnType<typeof useAppTheme> | undefined;
  function Probe() {
    theme = useAppTheme();
    return null;
  }
  renderToStaticMarkup(createElement(AppThemeProvider, { children: createElement(Probe), userId }));
  if (!theme) throw new Error('The appearance provider did not render its child.');
  return theme;
}

describe('appearance preference', () => {
  it.each(['light', 'dark', 'system'] as const)('restores %s from storage', (preference) => {
    expect(readThemePreference(preference)).toBe(preference);
  });

  it.each([null, '', 'unrecognized'])('defaults to Dark for %j', (stored) => {
    expect(readThemePreference(stored)).toBe('dark');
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

it('restores each account’s own theme and uses Dark for new accounts', () => {
  const stored = new Map([[appearanceStorageKey('first'), 'light'], [appearanceStorageKey('second'), 'system']]);
  jest.mocked(storage.getItemSync).mockImplementation((key) => stored.get(key) ?? null);
  expect(readFromFreshProvider('first')).toMatchObject({ preference: 'light', scheme: 'light' });
  expect(readFromFreshProvider('second')).toMatchObject({ preference: 'system' });
  expect(readFromFreshProvider('new')).toMatchObject({ preference: 'dark', scheme: 'dark' });
});
