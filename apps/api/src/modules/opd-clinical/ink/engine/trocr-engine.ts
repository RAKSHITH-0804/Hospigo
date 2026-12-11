import { Worker } from 'node:worker_threads';
import path from 'node:path';
import { splitLines, type InkDoc } from '../strokes';
import { HandwritingEngineError, type HandwritingEngine } from './handwriting-engine';
import { verifyModelDir } from './model-files';
import { greyToTensorData, renderLineGrey } from './render-line';

type Reply = {
  id: number;
  ok: boolean;
  text?: string;
  error?: string;
  size?: number;
  mean?: number;
  std?: number;
};

/**
 * TrOCR (handwritten, small) on onnxruntime-node, CPU only, inside a WORKER THREAD so the API stays responsive.
 * One line at a time. The model folder comes from the environment (HANDWRITING_MODEL_DIR) and is checked against its
 * SHA256SUMS. Nothing here talks to the network.
 */
export class TrocrEngine implements HandwritingEngine {
  readonly name = 'trocr-small-handwritten';
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, (r: Reply) => void>();
  private verified: Promise<boolean> | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private spec: { size: number; mean: number; std: number } | null = null;

  constructor(private readonly modelDir: string) {}

  isAvailable(): Promise<boolean> {
    this.verified ??= (async () => {
      const check = await verifyModelDir(this.modelDir);
      if (!check.ok) {
        return false;
      }
      try {
        require.resolve('onnxruntime-node');
        return true;
      } catch {
        return false;
      }
    })();
    return this.verified;
  }

  async recognise(doc: InkDoc, options: { lineTimeoutMs: number }): Promise<string> {
    if (!(await this.isAvailable())) {
      throw new HandwritingEngineError('UNAVAILABLE', 'the handwriting model is not installed');
    }
    // lines run one after the other, and so do two pages (concurrency 1)
    const run = this.chain.then(async () => {
      const spec = await this.getSpec(options.lineTimeoutMs);
      const texts: string[] = [];
      for (const line of splitLines(doc)) {
        const grey = renderLineGrey(line, spec.size, spec.size / 96);
        const pixels = greyToTensorData(grey, spec.mean, spec.std);
        const reply = await this.ask({ type: 'line', pixels }, options.lineTimeoutMs, [
          pixels.buffer as ArrayBuffer,
        ]);
        if (!reply.ok) {
          throw new HandwritingEngineError('FAILED', reply.error ?? 'recognition failed');
        }
        if (reply.text) {
          texts.push(reply.text);
        }
      }
      return texts.join('\n');
    });
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async getSpec(timeoutMs: number) {
    if (!this.spec) {
      const reply = await this.ask({ type: 'size' }, Math.max(timeoutMs, 60_000));
      if (!reply.ok) {
        throw new HandwritingEngineError('FAILED', reply.error ?? 'the model did not load');
      }
      this.spec = { size: reply.size ?? 384, mean: reply.mean ?? 0.5, std: reply.std ?? 0.5 };
    }
    return this.spec;
  }

  private start(): Worker {
    if (this.worker) {
      return this.worker;
    }
    const worker = new Worker(path.join(__dirname, 'trocr-worker.js'), {
      workerData: { modelDir: this.modelDir },
    });
    worker.on('message', (reply: Reply) => {
      this.pending.get(reply.id)?.(reply);
      this.pending.delete(reply.id);
    });
    worker.on('error', (error) => this.fail(error.message));
    worker.on('exit', () => this.fail('the handwriting worker stopped'));
    this.worker = worker;
    return worker;
  }

  private fail(message: string): void {
    for (const [id, done] of this.pending) {
      done({ id, ok: false, error: message });
    }
    this.pending.clear();
    this.worker = null;
  }

  /** One message to the worker with a time limit; a line that takes too long stops the worker (a new one starts next time). */
  private ask(
    message: Record<string, unknown>,
    timeoutMs: number,
    transfer: ArrayBuffer[] = [],
  ): Promise<Reply> {
    const id = this.nextId++;
    const worker = this.start();
    return new Promise<Reply>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        void worker.terminate();
        this.worker = null;
        this.spec = null;
        reject(new HandwritingEngineError('TIMEOUT', 'a line took too long to read'));
      }, timeoutMs);
      this.pending.set(id, (reply) => {
        clearTimeout(timer);
        resolve(reply);
      });
      worker.postMessage({ id, ...message }, transfer);
    });
  }
}
