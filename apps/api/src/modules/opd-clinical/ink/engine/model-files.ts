import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** The files of the handwriting model, as the install script downloads them (Hugging Face "Xenova/trocr-small-handwritten"). */
export const MODEL_SOURCE = {
  repo: 'Xenova/trocr-small-handwritten',
  host: 'https://huggingface.co',
  /** Saved (flat) in the model folder; the quantised ONNX files keep the download small. */
  files: [
    { remote: 'onnx/encoder_model_quantized.onnx', local: 'encoder_model_quantized.onnx' },
    { remote: 'onnx/decoder_model_quantized.onnx', local: 'decoder_model_quantized.onnx' },
    { remote: 'tokenizer.json', local: 'tokenizer.json' },
    { remote: 'config.json', local: 'config.json' },
    { remote: 'generation_config.json', local: 'generation_config.json' },
    { remote: 'preprocessor_config.json', local: 'preprocessor_config.json' },
  ],
  /** Written next to the model by the install script: "<sha256>  <file>" per line. */
  checksumFile: 'SHA256SUMS',
} as const;

export function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    fs.createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });
}

export type ModelCheck = { ok: true } | { ok: false; problem: string };

/** The folder holds every file and each one matches the SHA256SUMS written when it was downloaded. */
export async function verifyModelDir(dir: string): Promise<ModelCheck> {
  const sums = path.join(dir, MODEL_SOURCE.checksumFile);
  if (!fs.existsSync(sums)) {
    return { ok: false, problem: `${MODEL_SOURCE.checksumFile} is missing in ${dir}` };
  }
  const expected = new Map<string, string>();
  for (const line of fs.readFileSync(sums, 'utf8').split(/\r?\n/)) {
    const m = /^([0-9a-f]{64})\s+\*?(.+)$/.exec(line.trim());
    if (m) {
      expected.set(m[2] as string, m[1] as string);
    }
  }
  for (const f of MODEL_SOURCE.files) {
    const file = path.join(dir, f.local);
    const want = expected.get(f.local);
    if (!fs.existsSync(file) || !want) {
      return { ok: false, problem: `${f.local} is missing` };
    }
    if ((await sha256File(file)) !== want) {
      return { ok: false, problem: `${f.local} does not match its checksum` };
    }
  }
  return { ok: true };
}
