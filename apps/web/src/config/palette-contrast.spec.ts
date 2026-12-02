/**
 * @jest-environment node
 *
 * The colours of tokens.css (UI refactor, stage a) keep their contrast: text pairs reach 4.5:1
 * (WCAG 2.2 AA for normal text), and the border of an input stays 3:1 (see input-contrast.spec).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

function oklchToLinearSrgb(L: number, C: number, h: number): [number, number, number] {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  return [
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => Math.min(1, Math.max(0, v))) as [number, number, number];
}

/** oklchToLinearSrgb returns LINEAR sRGB, so the luminance is the weighted sum without a gamma step. */
function luminance(rgb: [number, number, number]): number {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

const css = readFileSync(join(__dirname, '../app/tokens.css'), 'utf8');

function lum(token: string): number {
  const match = css.match(
    new RegExp(`${token}:\\s*oklch\\(\\s*([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\s*\\)`),
  );
  expect(match).toBeTruthy();
  return luminance(oklchToLinearSrgb(Number(match![1]), Number(match![2]), Number(match![3])));
}

function ratio(foreground: string, background: string): number {
  const [hi, lo] = [lum(foreground), lum(background)].sort((a, b) => b - a) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('palette contrast (tokens.css)', () => {
  const PAIRS: Array<[string, string, string]> = [
    ['text on page', '--foreground', '--background'],
    ['muted text on page', '--muted-foreground', '--background'],
    ['muted text on a card', '--muted-foreground', '--card'],
    ['primary button text', '--primary-foreground', '--primary'],
    ['primary on a card (links, tabs)', '--primary', '--card'],
    ['success badge', '--success-fg', '--success-bg'],
    ['warning badge', '--warning-fg', '--warning-bg'],
    ['danger badge', '--danger-fg', '--danger-bg'],
    ['info badge', '--info-fg', '--info-bg'],
    ['navigation text', '--sidebar-foreground', '--sidebar'],
    ['navigation muted text', '--sidebar-muted', '--sidebar'],
    ['active navigation item', '--sidebar-accent-foreground', '--sidebar-accent'],
  ];
  it.each(PAIRS)('%s is at least 4.5:1', (_name, foreground, background) => {
    expect(ratio(foreground, background)).toBeGreaterThanOrEqual(4.5);
  });

  it('declares no hex colour and no fixed pixel size', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/(?<![\w-])\d+px\b/);
  });

  it('turns animation off for people who ask for less motion', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });

  it('controls are 44 high on touch screens and on screens up to 768 wide (36 for a desktop mouse)', () => {
    expect(css).toMatch(/--size-button-height:\s*2\.25rem/);
    const media = css.match(
      /@media \(pointer: coarse\), \(max-width: 48rem\)\s*\{\s*html:root\s*\{([^}]*)\}/,
    );
    expect(media).not.toBeNull();
    expect(media![1]).toMatch(/--size-button-height:\s*2\.75rem/);
    expect(media![1]).toMatch(/--size-input-height:\s*2\.75rem/);
  });

  it('labels, table headers, tones and charts are blue-grey: no teal or green outside success', () => {
    const design = readFileSync(join(__dirname, '../app/components.css'), 'utf8');
    const NEUTRAL = [
      '--label-tone',
      '--table-header',
      '--tone-teal-bg',
      '--tone-teal-fg',
      '--canvas',
    ];
    for (const name of NEUTRAL) {
      const match = design.match(
        new RegExp(name + String.raw`:\s*oklch\(\s*[\d.]+\s+[\d.]+\s+([\d.]+)`),
      );
      expect(match).not.toBeNull();
      const hue = Number(match![1]);
      expect(hue < 140 || hue > 235).toBe(true);
    }
    expect(design).not.toMatch(
      /\.chart-[a-z0-9]+\s*\{[^}]*oklch\([\d.]+ [\d.]+ (1[4-9]\d|2[0-3]\d)\)/,
    );
  });
});
