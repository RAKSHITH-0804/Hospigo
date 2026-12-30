/**
 * @jest-environment node
 *
 * jsdom lays nothing out, so the widths that decide when the report tables stack are checked in the style sheet.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) =>
  readFileSync(join(__dirname, file), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');

describe('report and record tables', () => {
  const css = read('globals.css');

  it('stack by width only in a narrow box, and only on screen (paper keeps the tables)', () => {
    const screen = css.match(
      /@media screen \{\n {2}\.table-fit\.is-stacked \{[\s\S]*?@container table-fit \(width < (\d+)rem\)/,
    );
    expect(screen).not.toBeNull();
    expect(Number(screen![1])).toBeLessThanOrEqual(30);
    expect(css.match(/@container table-fit/g)).toHaveLength(1);
    expect(css.match(/\.table-fit\.is-stacked/g)).toHaveLength(1);
  });

  it('sit side by side only when each has room for seven columns', () => {
    const rules = [css, read('components.css')].join('\n').match(/\.report-sections \{[^}]*\}/g);
    expect(rules).toHaveLength(1);
    expect(rules![0]).toContain('minmax(min(100%, 44rem), 1fr)');
  });
});
