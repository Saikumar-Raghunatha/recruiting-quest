// Exports the app palettes and shared spacing, radius, and typography scales.

import palettes from './palettes.json';

export type ThemeColors = typeof palettes.light;
export const colorsByScheme: Readonly<Record<keyof typeof palettes, ThemeColors>> = palettes;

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
