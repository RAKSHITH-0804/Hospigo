import { splitLines, type InkDoc } from '../strokes';
import { HandwritingEngineError, type HandwritingEngine } from './handwriting-engine';

/** For tests only: gives "line 1 of n" style text, or fails or stalls on request. No model, no download. */
export class FakeHandwritingEngine implements HandwritingEngine {
  readonly name = 'fake';
  available = true;
  failWith: 'FAILED' | 'TIMEOUT' | null = null;
  text: string | null = null;
  calls = 0;
  async isAvailable(): Promise<boolean> {
    return this.available;
  }
  async recognise(doc: InkDoc): Promise<string> {
    this.calls += 1;
    if (!this.available) {
      throw new HandwritingEngineError('UNAVAILABLE', 'fake engine switched off');
    }
    if (this.failWith) {
      throw new HandwritingEngineError(this.failWith, 'fake engine failure');
    }
    return (
      this.text ??
      splitLines(doc)
        .map((_, i) => `fake line ${i + 1}`)
        .join('\n')
    );
  }
}
