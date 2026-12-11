/* eslint-disable @typescript-eslint/no-require-imports -- a plain CommonJS worker file, loaded by node itself */
'use strict';
// Runs in a worker thread: loads the TrOCR handwriting model with onnxruntime-node (CPU only, no network) and
// answers recognise messages one at a time. Everything it reads is in the model folder it is given.
const { parentPort, workerData } = require('node:worker_threads');
const fs = require('node:fs');
const path = require('node:path');

const dir = workerData.modelDir;
const readJson = (name) => {
  const file = path.join(dir, name);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
};
const pick = (names) => {
  for (const n of names) {
    const f = path.join(dir, n);
    if (fs.existsSync(f)) return f;
  }
  throw new Error('model file missing: ' + names[0]);
};

let ort;
let encoder;
let decoder;
let tok;
let cfg;

// token id -> text, from tokenizer.json (works for byte-level BPE and for sentencepiece style files)
function loadTokenizer() {
  const t = readJson('tokenizer.json');
  const idToToken = new Map();
  const vocab = t.model && t.model.vocab;
  if (Array.isArray(vocab))
    vocab.forEach((entry, i) => idToToken.set(i, Array.isArray(entry) ? entry[0] : entry));
  else if (vocab) Object.entries(vocab).forEach(([token, id]) => idToToken.set(id, token));
  const special = new Set((t.added_tokens || []).filter((a) => a.special).map((a) => a.id));
  for (const a of t.added_tokens || []) idToToken.set(a.id, a.content);
  const asString = JSON.stringify(t.decoder || {}) + JSON.stringify(t.pre_tokenizer || {});
  const byteLevel = asString.includes('ByteLevel');
  // GPT-2 byte <-> unicode table
  const bytes = [];
  for (let i = 33; i <= 126; i += 1) bytes.push(i);
  for (let i = 161; i <= 172; i += 1) bytes.push(i);
  for (let i = 174; i <= 255; i += 1) bytes.push(i);
  const chars = bytes.slice();
  let n = 0;
  for (let b = 0; b < 256; b += 1) {
    if (!bytes.includes(b)) {
      bytes.push(b);
      chars.push(256 + n);
      n += 1;
    }
  }
  const unicodeToByte = new Map(chars.map((c, i) => [String.fromCharCode(c), bytes[i]]));
  return { idToToken, special, byteLevel, unicodeToByte };
}

function decode(ids) {
  const parts = [];
  for (const id of ids) {
    if (tok.special.has(id)) continue;
    const token = tok.idToToken.get(id);
    if (token !== undefined) parts.push(token);
  }
  const joined = parts.join('');
  if (tok.byteLevel) {
    const raw = Uint8Array.from([...joined].map((ch) => tok.unicodeToByte.get(ch) ?? 63));
    return Buffer.from(raw).toString('utf8').trim();
  }
  return joined.replace(/\u2581/g, ' ').trim();
}

async function load() {
  ort = require('onnxruntime-node');
  const opts = { executionProviders: ['cpu'], graphOptimizationLevel: 'all' };
  encoder = await ort.InferenceSession.create(
    pick(['encoder_model_quantized.onnx', 'encoder_model.onnx']),
    opts,
  );
  decoder = await ort.InferenceSession.create(
    pick(['decoder_model_quantized.onnx', 'decoder_model.onnx']),
    opts,
  );
  tok = loadTokenizer();
  const model = readJson('config.json');
  const gen = readJson('generation_config.json');
  const pre = readJson('preprocessor_config.json');
  const dec = model.decoder || {};
  cfg = {
    start:
      gen.decoder_start_token_id ?? model.decoder_start_token_id ?? dec.decoder_start_token_id ?? 2,
    eos: gen.eos_token_id ?? model.eos_token_id ?? dec.eos_token_id ?? 2,
    maxTokens: Math.min(gen.max_length || 64, 96),
    size: (pre.size && (pre.size.height || pre.size)) || 384,
    mean: (pre.image_mean && pre.image_mean[0]) ?? 0.5,
    std: (pre.image_std && pre.image_std[0]) ?? 0.5,
  };
}

async function recognise(pixels) {
  const size = cfg.size;
  const input = new ort.Tensor('float32', pixels, [1, 3, size, size]);
  const enc = await encoder.run({ pixel_values: input });
  const hidden = enc.last_hidden_state || Object.values(enc)[0];
  const ids = [BigInt(cfg.start)];
  for (let step = 0; step < cfg.maxTokens; step += 1) {
    const out = await decoder.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids), [1, ids.length]),
      encoder_hidden_states: hidden,
    });
    const logits = out.logits;
    const vocab = logits.dims[2];
    const offset = (ids.length - 1) * vocab;
    let best = 0;
    let bestValue = -Infinity;
    for (let v = 0; v < vocab; v += 1) {
      const value = logits.data[offset + v];
      if (value > bestValue) {
        bestValue = value;
        best = v;
      }
    }
    if (best === cfg.eos) break;
    ids.push(BigInt(best));
  }
  return decode(ids.slice(1).map(Number));
}

let ready = null;
parentPort.on('message', async (msg) => {
  try {
    ready = ready || load();
    await ready;
    if (msg.type === 'size') {
      parentPort.postMessage({
        id: msg.id,
        ok: true,
        size: cfg.size,
        mean: cfg.mean,
        std: cfg.std,
      });
      return;
    }
    const text = await recognise(msg.pixels);
    parentPort.postMessage({ id: msg.id, ok: true, text });
  } catch (error) {
    parentPort.postMessage({
      id: msg.id,
      ok: false,
      error: String((error && error.message) || error),
    });
  }
});
