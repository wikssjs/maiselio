import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8');

function hexToRgb(hex: string): [number, number, number] {
  const normalized = hex.replace('#', '');
  return [0, 2, 4].map((offset) => Number.parseInt(normalized.slice(offset, offset + 2), 16)) as [
    number,
    number,
    number,
  ];
}

function relativeLuminance(hex: string): number {
  const channels = hexToRgb(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(a: string, b: string): number {
  const [lighter, darker] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

function cssVariable(name: string): string {
  const match = css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'));
  if (!match) throw new Error(`Missing --${name} color token`);
  return match[1];
}

describe('keyboard focus indicator', () => {
  it('keeps an ink ring on white and a white ring on the blue CTA above 3:1', () => {
    const focusRule = css.match(/:focus-visible\s*\{([^}]*)\}/)?.[1] ?? '';
    const ink = cssVariable('ink');
    const white = cssVariable('white');
    const blue = cssVariable('blue');

    expect(focusRule).toMatch(/outline:\s*3px solid var\(--ink\)/);
    expect(focusRule).toMatch(/box-shadow:\s*0 0 0 3px var\(--white\)/);
    expect(contrastRatio(ink, white)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(white, blue)).toBeGreaterThanOrEqual(3);
  });
});
