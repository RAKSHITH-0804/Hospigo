import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MODEL_SOURCE, verifyModelDir } from './model-files';

describe('verifyModelDir (checksums of the handwriting model)', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-model-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  function install(content = 'x') {
    const sums: string[] = [];
    for (const f of MODEL_SOURCE.files) {
      fs.writeFileSync(path.join(dir, f.local), content + f.local);
      sums.push(
        `${createHash('sha256')
          .update(content + f.local)
          .digest('hex')}  ${f.local}`,
      );
    }
    fs.writeFileSync(path.join(dir, MODEL_SOURCE.checksumFile), sums.join('\n'));
  }

  it('accepts a folder whose files match the checksum list', async () => {
    install();
    expect(await verifyModelDir(dir)).toEqual({ ok: true });
  });

  it('refuses a folder without the checksum list, a missing file and a changed file', async () => {
    expect((await verifyModelDir(dir)).ok).toBe(false);
    install();
    fs.appendFileSync(path.join(dir, MODEL_SOURCE.files[0]!.local), 'tamper');
    expect(await verifyModelDir(dir)).toMatchObject({
      ok: false,
      problem: expect.stringContaining('checksum'),
    });
    install();
    fs.rmSync(path.join(dir, MODEL_SOURCE.files[1]!.local));
    expect(await verifyModelDir(dir)).toMatchObject({
      ok: false,
      problem: expect.stringContaining('missing'),
    });
  });
});
