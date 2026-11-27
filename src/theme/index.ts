// Single source of truth for colors, spacing, radii and font sizes. No screen hard-codes a color.

/** Dark game-style palette. Accent is UT burnt orange. */
export const colors = {
  /** App background (near-black with a slight blue cast). */
  background: '#0E0F12',
  /** Cards and raised panels. */
  surface: '#191B20',
  /** A pressed or selected panel. */
  surfaceAlt: '#23262D',
  /** Hairline borders. */
  border: '#2E323A',

  /** UT burnt orange — the accent for active tabs, buttons and progress. */
  accent: '#BF5700',
  /** Lighter orange for pressed states and glows. */
  accentSoft: '#E2762A',
  /** Very dim orange wash behind accented content. */
  accentWash: '#2A1708',

  /** Primary text. */
  text: '#F5F6F7',
  /** Labels and secondary lines. */
  textMuted: '#A3A9B4',
  /** Disabled / locked text. */
  textFaint: '#6B7280',
  /** Text drawn on top of the accent color. */
  textOnAccent: '#FFFFFF',

  /** Mission / status colors used on the journey map. */
  success: '#3FB950',
  warning: '#D9A016',
  danger: '#E5534B',
  locked: '#434852',
} as const;

/** Spacing scale in points. Use these instead of raw numbers. */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

/** Corner radii. */
export const radii = {
  sm: 6,
  md: 10,
  lg: 16,
  xl: 24,
  pill: 999,
} as const;

/** Font sizes in points. */
export const fontSizes = {
  xs: 11,
  sm: 13,
  md: 15,
  lg: 18,
  xl: 22,
  xxl: 28,
  display: 34,
} as const;

/** Font weights, named so screens don't pass raw strings. */
export const fontWeights = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
} as const;

export const theme = { colors, spacing, radii, fontSizes, fontWeights } as const;

export default theme;
