// Defines the light and dark palettes and shared spacing, shape, and typography.

export const colorsByScheme = {
  light: {
    background: '#FBF5EC',
    surface: '#FFFFFF',
    surfaceAlt: '#FAF0E6',
    border: '#EADBC8',
    accent: '#D9641E',
    text: '#2B211C',
    textMuted: '#7A6A5E',
    textOnAccent: '#1F1814',
    success: '#426B3D',
    warning: '#795400',
    danger: '#A33B35',
    info: '#3F6378',
    scrim: 'rgba(31, 24, 20, 0.5)',
    disabledSurface: '#EEE4D7',
    disabledText: '#65554A',
    disabledBorder: '#8C796B',
    focus: '#2B211C',
    controlBorder: '#8C796B',
  },
  dark: {
    background: '#1F1814',
    surface: '#2B221C',
    surfaceAlt: '#312720',
    border: '#4A3C33',
    accent: '#F08A3C',
    text: '#F6EBDD',
    textMuted: '#B5A596',
    textOnAccent: '#1F1814',
    success: '#8FB08A',
    warning: '#F2C14E',
    danger: '#D8756B',
    info: '#8FB4C9',
    scrim: 'rgba(31, 24, 20, 0.75)',
    disabledSurface: '#3C3028',
    disabledText: '#CBBCAF',
    disabledBorder: '#8B7667',
    focus: '#F6EBDD',
    controlBorder: '#8B7667',
  },
};

export type ThemeColors = typeof colorsByScheme.dark;

/** Minimum height and width of native touch controls, in logical points. */
export const minTapTarget = 44;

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

export const fontFamilies = {
  regular: 'Nunito-Regular',
  semibold: 'Nunito-SemiBold',
  bold: 'Nunito-Bold',
} as const;
