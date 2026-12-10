/**
 * Downloads the handwriting model to the folder HANDWRITING_MODEL_DIR (ONE time, on a machine with internet), checks every
 * file against the SHA-256 that the publisher lists (Hugging Face gives it for the big files), and writes SHA256SUMS next to
 * them. For an offline server: run this on any PC, then copy the whole folder by hand to the server and set
 * HANDWRITING_MODEL_DIR there. The API only reads the folder; it never downloads anything.
 *
 * Usage: npm run ocr:install -w @hospigo/api
 */
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { MODEL_SOURCE, sha256File } from '../src/modules/opd-clinical/ink/engine/model-files';

async function main(): Promise<void> {
  try {
    process.loadEnvFile(path.resolve(__dirname, '../../../.env'));
  } catch {
    // the folder may come from the real environment instead
  }
  const dir = process.env.HANDWRITING_MODEL_DIR;
  if (!dir) {
    throw new Error('Set HANDWRITING_MODEL_DIR (the folder for the model) in .env first.');
  }
  fs.mkdirSync(dir, { recursive: true });
  const base = `${MODEL_SOURCE.host}/${MODEL_SOURCE.repo}`;
  // what the publisher says each file's SHA-256 is (only files stored with git-lfs carry one)
  const listing = (await (
    await fetch(`${MODEL_SOURCE.host}/api/models/${MODEL_SOURCE.repo}/tree/main?recursive=1`)
  ).json()) as Array<{
    path: string;
    lfs?: { oid: string };
  }>;
  const lines: string[] = [];
  for (const f of MODEL_SOURCE.files) {
    const target = path.join(dir, f.local);
    process.stdout.write(`${f.local} ... `);
    const res = await fetch(`${base}/resolve/main/${f.remote}`);
    if (!res.ok || !res.body) {
      throw new Error(`download failed for ${f.remote}: HTTP ${res.status}`);
    }
    await pipeline(Readable.fromWeb(res.body as never), fs.createWriteStream(target));
    const sum = await sha256File(target);
    const published = listing.find((x) => x.path === f.remote)?.lfs?.oid;
    if (published && published !== sum) {
      fs.rmSync(target);
      throw new Error(
        `${f.local}: checksum does not match the publisher's (${published}). Deleted; try again.`,
      );
    }
    lines.push(`${sum}  ${f.local}`);
    console.log(
      published ? 'ok (matches the publisher checksum)' : 'ok (small file, checksum recorded)',
    );
  }
  fs.writeFileSync(path.join(dir, MODEL_SOURCE.checksumFile), `${lines.join('\n')}\n`);
  console.log(
    `\nDone. ${lines.length} files in ${dir}. SHA256SUMS written; the API checks it every time it starts.`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
