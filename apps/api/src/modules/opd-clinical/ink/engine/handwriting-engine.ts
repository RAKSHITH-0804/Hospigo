import type { InkDoc } from '../strokes';

/** Why a conversion did not give text. The strokes stay saved either way; the doctor types the text. */
export class HandwritingEngineError extends Error {
  constructor(
    readonly reason: 'UNAVAILABLE' | 'TIMEOUT' | 'FAILED',
    message: string,
  ) {
    super(message);
  }
}

/**
 * Turns pen strokes into text. Runs ON OUR OWN SERVER only: an implementation must never call an outside
 * service. Swap the engine by providing another class under HANDWRITING_ENGINE; no screen changes.
 */
export interface HandwritingEngine {
  readonly name: string;
  /** false when the engine or its model files are not installed (the Settings switch then stays off). */
  isAvailable(): Promise<boolean>;
  /** The text of the whole page, lines top to bottom joined by a newline. Throws HandwritingEngineError. */
  recognise(doc: InkDoc, options: { lineTimeoutMs: number }): Promise<string>;
}

export const HANDWRITING_ENGINE = Symbol('HANDWRITING_ENGINE');
