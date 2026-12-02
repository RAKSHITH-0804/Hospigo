/**
 * @jest-environment node
 *
 * Scan (UI refactor): no prototype wording and no hard-coded hex colour anywhere in src. Colours live
 * in the theme CSS files (written as oklch); code reads them through tokens.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

const SRC = __dirname;
const BANNED = ['Design reference', 'Demo workspace', 'Illustrative'];
const HEX = /#[0-9a-fA-F]{3,8}\b/;

function walk(dir: string, files: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      walk(full, files);
    } else if (/\.(ts|tsx|css)$/.test(name) && !/\.spec\.(ts|tsx)$/.test(name)) {
      files.push(full);
    }
  }
  return files;
}

describe('UI strings scan', () => {
  const files = walk(SRC);

  it('has no prototype wording in any source file', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const word of BANNED) {
        if (text.includes(word)) {
          offenders.push(`${relative(SRC, file)}: ${word}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('has no hex colour in any source file (the theme files use oklch)', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      const hit = text.match(HEX);
      if (hit) {
        offenders.push(`${relative(SRC, file)}: ${hit[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
