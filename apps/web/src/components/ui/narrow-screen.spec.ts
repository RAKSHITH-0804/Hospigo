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

  it('a long branch name wraps at every width, on the button and in the list, and is never cut off', () => {
    const all = css('kit.css');
    // unindented: outside every media query
    expect(all).toMatch(
      /^\.shell-context \.shell-branch-chip-text,\n\.shell-context \.shell-branch-switcher-item-name \{[^}]*white-space: normal;/m,
    );
    expect(all).toMatch(
      /^\.shell-context \.shell-branch-switcher-trigger \{\n {2}max-width: 100%;/m,
    );
  });

  it('long names never squeeze the top bar buttons: back, bell and account keep their content', () => {
    const all = css('kit.css');
    expect(all).toMatch(/^\.shell-topbar-right \{\n {2}min-width: min-content;/m);
    expect(all).toMatch(/^\.shell-topbar-left \{\n[^}]*min-width: min-content;/m);
  });

  it('on a phone the hospital and branch share one line, and the branch button keeps its size', () => {
    const all = css('kit.css');
    const start = all.indexOf('the hospital and branch take a line of their own');
    const phone = all.slice(start, all.indexOf('\n}\n', start));
    expect(phone).toMatch(/\.shell-context-text \{[^}]*flex-flow: row wrap;/);
    // the list of branches opens from the start of the line, so it cannot leave the screen
    expect(phone).toMatch(/\.shell-branch-switcher \{\s*position: static;/);
    expect(all).toMatch(
      /\.shell-context \.shell-branch-switcher-trigger \{\s*min-height: var\(--size-touch\);/,
    );
  });

  it('the last stacked card draws no second line inside the table box', () => {
    const all = css('globals.css');
    expect(all).toMatch(/& \.ui-table tbody tr:last-child \{\s*border-block-end: 0;/);
  });

  it('a chosen filter is the accent tab with a primary line in both themes', () => {
    const all = css('kit.css');
    const start = all.indexOf(".kit-filter[aria-pressed='true'] {");
    const body = all.slice(start, all.indexOf('}', start));
    expect(body).toContain('background: var(--accent)');
    expect(body).toContain('color: var(--accent-foreground)');
    expect(body).toContain('border-bottom-color: var(--primary)');
  });

  it('on a phone the breadcrumb has its own line above the icon and title', () => {
    const all = css('kit.css');
    expect(all).toContain('.page-header:has(> .page-icon) > div > div:has(> .kit-breadcrumb)');
  });
});
