// Checks the contrast of the text and focus tokens against their actual surfaces.
import { colorsByScheme, minTapTarget } from '@/theme';

function luminance(hex: string): number {
  const channels = hex.slice(1).match(/.{2}/g)!.map((pair) => {
    const value = parseInt(pair, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a: string, b: string): number {
  const values = [luminance(a), luminance(b)];
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
}

describe.each(Object.entries(colorsByScheme))('%s accessibility tokens', (_scheme, colors) => {
  it('keeps button labels and helper text at 4.5:1 or better', () => {
    expect(contrast(colors.textOnAccent, colors.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.disabledText, colors.disabledSurface)).toBeGreaterThanOrEqual(4.5);
    for (const surface of [colors.background, colors.surface, colors.surfaceAlt]) {
      expect(contrast(colors.textMuted, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colors.textFaint, surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps status, prompt, and locked-state text readable', () => {
    for (const ink of [colors.text, colors.textMuted, colors.textFaint, colors.accentSoft,
      colors.warning, colors.danger, colors.success]) {
      for (const surface of [colors.background, colors.surface, colors.surfaceAlt, colors.accentWash]) {
        expect(contrast(ink, surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const status of [colors.locked, colors.statusSuccess, colors.statusWarning, colors.statusDanger]) {
      expect(contrast(colors.textOnAccent, status)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(colors.textMuted, colors.disabledSurface)).toBeGreaterThanOrEqual(4.5);
    for (const surface of [colors.background, colors.surface, colors.surfaceAlt]) {
      expect(contrast(colors.controlBorder, surface)).toBeGreaterThanOrEqual(3);
    }
  });

  it('keeps keyboard focus visible against controls and their surroundings', () => {
    for (const surface of [colors.background, colors.surface, colors.surfaceAlt, colors.accent]) {
      expect(contrast(colors.focus, surface)).toBeGreaterThanOrEqual(3);
    }
  });
});

it('sets a 44-point minimum for native touch controls', () => {
  expect(minTapTarget).toBeGreaterThanOrEqual(44);
});
