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

  it('controls are 44 high on touch screens and on screens up to 768 wide (38 for a desktop mouse)', () => {
    expect(css).toMatch(/--size-button-height:\s*2\.375rem/);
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

/*
 * The dark theme (approved UI design): one block in tokens.css that must cover every colour token,
 * keep the same text pairs readable, and never apply on paper.
 */
describe('palette contrast, both themes', () => {
  const app = (file: string) =>
    readFileSync(join(__dirname, '../app', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const tokens = app('tokens.css');
  const [lightPart = '', darkPart = ''] = tokens.split(/@media screen\s*\{/);
  const darkBlock = darkPart.match(/html:root\[data-theme='dark'\]\s*\{([^}]*)\}/)?.[1] ?? '';

  function declarations(source: string, into = new Map<string, string>()): Map<string, string> {
    for (const [, name, value] of source.matchAll(/(--[a-z0-9-]+):\s*([^;{}]+);/g)) {
      if (!into.has(name!)) {
        into.set(name!, value!.trim());
      }
    }
    return into;
  }

  const light = declarations(app('components.css').match(/:root\s*\{([^}]*)\}/)![1]!);
  declarations(app('globals.css').match(/--input-border:[^;]+;/)![0], light);
  declarations(lightPart, light);
  const dark = new Map([...light, ...declarations(darkBlock)]);

  function colour(theme: Map<string, string>, token: string): number {
    const value = theme.get(token) ?? '';
    const alias = value.match(/^var\((--[a-z0-9-]+)\)$/);
    if (alias) {
      return colour(theme, alias[1]!);
    }
    const parts = value.match(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/);
    if (!parts) {
      throw new Error(`${token} is not a plain colour: ${value}`);
    }
    return luminance(oklchToLinearSrgb(Number(parts[1]), Number(parts[2]), Number(parts[3])));
  }

  function contrast(theme: Map<string, string>, one: string, two: string): number {
    const [hi, lo] = [colour(theme, one), colour(theme, two)].sort((a, b) => b - a) as [
      number,
      number,
    ];
    return (hi + 0.05) / (lo + 0.05);
  }

  const TONES = ['blue', 'teal', 'green', 'amber', 'rose', 'violet', 'sky', 'orange'];
  const BADGES = ['success', 'warning', 'info', 'danger', 'neutral', 'navy'];
  const TEXT: Array<[string, string]> = [
    ['--foreground', '--background'],
    ['--card-foreground', '--card'],
    ['--popover-foreground', '--popover'],
    ['--muted-foreground', '--background'],
    ['--muted-foreground', '--card'],
    ['--muted-foreground', '--surface-2'],
    ['--label-tone', '--table-header'],
    ['--primary', '--card'],
    ['--primary', '--background'],
    ['--primary-foreground', '--primary'],
    ['--on-solid', '--primary-solid'],
    ['--on-solid', '--tone-green-solid'],
    ['--accent-foreground', '--accent'],
    ['--destructive', '--card'],
    ['--brand-ink', '--card'],
    ['--success-fg', '--success-bg'],
    ['--warning-fg', '--warning-bg'],
    ['--danger-fg', '--danger-bg'],
    ['--info-fg', '--info-bg'],
    ['--sidebar-foreground', '--sidebar'],
    ['--sidebar-muted', '--sidebar'],
    ['--sidebar-foreground', '--sidebar-hover'],
    ['--sidebar-accent-foreground', '--sidebar-accent'],
    ['--paper-ink', '--paper'],
    ['--paper-muted', '--paper'],
    ['--paper-primary', '--paper'],
    ...TONES.map((t): [string, string] => [`--tone-${t}-fg`, `--tone-${t}-bg`]),
    ...BADGES.map((b): [string, string] => [`--badge-${b}-foreground`, `--badge-${b}`]),
  ];

  describe.each([
    ['light', light],
    ['dark', dark],
  ])('%s', (_theme, theme) => {
    it.each(TEXT)('%s on %s is at least 4.5:1', (foreground, background) => {
      expect(contrast(theme, foreground, background)).toBeGreaterThanOrEqual(4.5);
    });

    it('keeps the border of an input at least 3:1', () => {
      expect(contrast(theme, '--input-border', '--card')).toBeGreaterThanOrEqual(3);
    });

    it('has no teal or green chart colour', () => {
      for (const [name, value] of theme) {
        const hue = name.startsWith('--chart-') && value.match(/^oklch\([\d.]+ [\d.]+ ([\d.]+)\)$/);
        if (hue) {
          expect(Number(hue[1]) < 140 || Number(hue[1]) > 235).toBe(true);
        }
      }
    });
  });

  it('gives every colour token a dark value (paper is the same in every theme)', () => {
    const covered = declarations(darkBlock);
    const missing = [...light]
      .filter(([name, value]) => value.includes('oklch(') && !name.startsWith('--paper'))
      .filter(([name]) => !covered.has(name))
      .map(([name]) => name);
    expect(missing).toEqual([]);
    expect([...covered.keys()].filter((name) => name.startsWith('--paper'))).toEqual([]);
  });

  // what an element on a paper surface resolves to while the screen is dark
  const paperBlock = darkPart.match(/\.pen-scroll\s*\)\s*\{([^}]*)\}/)?.[1] ?? '';
  const paper = new Map([...dark, ...declarations(paperBlock)]);

  it.each(TEXT)(
    'on paper in the dark theme, %s on %s is at least 4.5:1',
    (foreground, background) => {
      expect(contrast(paper, foreground, background)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('gives every dark token its light or paper value again on paper', () => {
    const wrong = [...declarations(darkBlock).keys()].filter((name) => {
      const value = declarations(paperBlock).get(name);
      return value === undefined || (value !== light.get(name) && !value.includes('var(--paper'));
    });
    expect(wrong).toEqual([]);
    expect(contrast(paper, '--input-border', '--card')).toBeGreaterThanOrEqual(3);
  });

  it('keeps the dark theme off paper: screen only, with a matching colour scheme', () => {
    expect(darkPart).toContain("html:root[data-theme='dark']");
    expect(lightPart).not.toContain('data-theme');
    expect(lightPart).toMatch(/color-scheme:\s*light/);
    expect(darkBlock).toMatch(/color-scheme:\s*dark/);
    for (const sheet of ['.print-root', '.print-sheet', '.csheet', '.pb-bill', '.pen-scroll']) {
      expect(darkPart).toContain(sheet);
    }
  });
});
