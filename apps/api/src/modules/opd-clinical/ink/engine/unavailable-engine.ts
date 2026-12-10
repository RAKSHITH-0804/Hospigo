import { HandwritingEngineError, type HandwritingEngine } from './handwriting-engine';

/** Used when no model is installed: conversion is off, pen writing still works. */
export class UnavailableEngine implements HandwritingEngine {
  readonly name = 'none';
  async isAvailable(): Promise<boolean> {
    return false;
  }
  async recognise(): Promise<string> {
    throw new HandwritingEngineError('UNAVAILABLE', 'no handwriting engine is installed');
  }
}
