/**
 * Real-engine check, by hand: verifies the model folder (checksums), loads the engine and reads a small block-letter
 * sample (or a strokes JSON file you pass), then prints the text and the time per line. Not part of CI (CI has no model).
 *
 * Usage: npm run ocr:check -w @hospigo/api            (built-in sample "HELLO")
 *        npm run ocr:check -w @hospigo/api -- my-strokes.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { TrocrEngine } from '../src/modules/opd-clinical/ink/engine/trocr-engine';
import { verifyModelDir } from '../src/modules/opd-clinical/ink/engine/model-files';
import {
  checkInk,
  splitLines,
  type InkDoc,
  type InkPoint,
} from '../src/modules/opd-clinical/ink/strokes';

/** Block letters H E L L O drawn as simple strokes on a 40 x 60 cell. */
function sample(): InkDoc {
  const p = (x: number, y: number, t: number): InkPoint => [x, y, 0.5, t];
  const letter = (ox: number, segs: Array<Array<[number, number]>>) =>
    segs.map((s) => ({ pts: s.map(([x, y], i) => p(ox + x, 30 + y, i * 8)) }));
  return {
    v: 1,
    width: 400,
    height: 120,
    lineHeight: 120,
    strokes: [
      ...letter(10, [
        [
          [0, 0],
          [0, 60],
        ],
        [
          [30, 0],
          [30, 60],
        ],
        [
          [0, 30],
          [30, 30],
        ],
      ]),
      ...letter(60, [
        [
          [30, 0],
          [0, 0],
          [0, 60],
          [30, 60],
        ],
        [
          [0, 30],
          [25, 30],
        ],
      ]),
      ...letter(110, [
        [
          [0, 0],
          [0, 60],
          [28, 60],
        ],
      ]),
      ...letter(150, [
        [
          [0, 0],
          [0, 60],
          [28, 60],
        ],
      ]),
      ...letter(190, [
        [
          [0, 0],
          [30, 0],
          [30, 60],
          [0, 60],
          [0, 0],
        ],
      ]),
    ],
  };
}

async function main(): Promise<void> {
  try {
    process.loadEnvFile(path.resolve(__dirname, '../../../.env'));
  } catch {
    // may come from the real environment
  }
  const dir = process.env.HANDWRITING_MODEL_DIR;
  if (!dir) {
    throw new Error('HANDWRITING_MODEL_DIR is not set.');
  }
  const check = await verifyModelDir(dir);
  console.log(
    'model folder:',
    check.ok ? 'every file matches SHA256SUMS' : `PROBLEM: ${check.problem}`,
  );
  if (!check.ok) {
    process.exit(1);
  }
  const file = process.argv[2];
  let doc = sample();
  if (file) {
    const parsed = checkInk(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (!parsed.ok) {
      throw new Error(`the strokes file is not valid (${parsed.reason})`);
    }
    doc = parsed.doc;
  }
  const engine = new TrocrEngine(dir);
  console.log('engine available:', await engine.isAvailable());
  const lines = splitLines(doc).length;
  const started = Date.now();
  const text = await engine.recognise(doc, {
    lineTimeoutMs: Number(process.env.HANDWRITING_LINE_TIMEOUT_MS ?? 20_000),
  });
  const ms = Date.now() - started;
  console.log(`read ${lines} line(s) in ${ms} ms (first call includes loading the model)`);
  console.log('text:', JSON.stringify(text));
  process.exit(0);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
