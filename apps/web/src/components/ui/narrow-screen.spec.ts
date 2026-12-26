/**
 * @jest-environment node
 */
import { readFileSync } from 'fs';
import { join } from 'path';

// jsdom lays nothing out, so these hold the rules themselves in place
const css = (file: string) =>
  readFileSync(join(__dirname, '../../app', file), 'utf8').replace(/\r\n/g, '\n');

describe('narrow screens', () => {
  it('a printed sheet is scaled to the width on screen only, never on paper', () => {
    const all = css('globals.css');
    const start = all.indexOf('@media screen and (width < 52rem) {');
    expect(start).toBeGreaterThanOrEqual(0);
    const block = all.slice(start, all.indexOf('\n}\n', start));
    expect(block).toContain('.print-bare .print-sheet');
    expect(block).toContain('var(--sheet-width)');
    expect(all.match(/zoom: min\(/g)).toHaveLength(1);
  });

  it('a chart value is drawn on the card colour, not on a bar', () => {
    const all = css('components.css');
    const start = all.indexOf('.chart-bar-value {');
    const body = all.slice(start, all.indexOf('}', start));
    expect(body).toContain('background: var(--card)');
    expect(body).toContain('color: var(--foreground)');
  });

  it('on a phone the breadcrumb has its own line above the icon and title', () => {
    const all = css('kit.css');
    expect(all).toContain('.page-header:has(> .page-icon) > div > div:has(> .kit-breadcrumb)');
  });
});
