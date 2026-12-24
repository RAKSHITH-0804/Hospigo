import { RadiologyRuleError } from '../radiology-core/radiology-errors';
import { RADIOLOGY_CONFIG as C, TYPED_REPORT } from '../radiology-core/radiology.config';

export type TypedReportInput = { findings: string; impression: string; reason: string | null };

/** Control characters other than a tab and a line break (they have no place in a report and break PDF text). */
function hasBadControl(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if ((code < 0x20 && code !== 0x09 && code !== 0x0a) || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function text(raw: unknown, field: string, max: number): string {
  if (typeof raw !== 'string') {
    throw new RadiologyRuleError(field, 'REQUIRED');
  }
  // the line breaks of every system become one kind, and the ends are trimmed
  const value = raw.replace(/\r\n?/g, '\n').trim();
  if (value.length === 0) {
    throw new RadiologyRuleError(field, 'REQUIRED');
  }
  if (value.length > max) {
    throw new RadiologyRuleError(field, 'TOO_LONG');
  }
  if (hasBadControl(value)) {
    throw new RadiologyRuleError(field, 'INVALID_CHARACTERS');
  }
  return value;
}

/**
 * The body of a typed report: Findings and Impression (both required) and, for a new version of an existing report, the
 * written reason. Anything else in the body is ignored.
 */
export function parseTypedReport(body: unknown, needsReason: boolean): TypedReportInput {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const findings = text(b.findings, 'findings', TYPED_REPORT.findingsMax);
  const impression = text(b.impression, 'impression', TYPED_REPORT.impressionMax);
  let reason: string | null = null;
  if (needsReason) {
    if (typeof b.reason !== 'string') {
      throw new RadiologyRuleError('reason', 'REQUIRED');
    }
    reason = b.reason.trim();
    if (reason.length < 3) {
      throw new RadiologyRuleError('reason', 'TOO_SHORT');
    }
    if (reason.length > C.reasonMax) {
      throw new RadiologyRuleError('reason', 'TOO_LONG');
    }
    if (hasBadControl(reason)) {
      throw new RadiologyRuleError('reason', 'INVALID_CHARACTERS');
    }
  }
  return { findings, impression, reason };
}
