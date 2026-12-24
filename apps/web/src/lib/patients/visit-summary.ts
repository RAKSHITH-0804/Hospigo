import type { InkDoc } from '@/lib/opd/ink';

/** The read-only summary of one completed visit (the Consultation view on the patient page). No UI text here. */
export type VisitSummary = {
  visitId: string;
  visitDate: string;
  visitType: string;
  previousVisitId: string | null;
  branch: { id: string; name: string };
  doctor: { id: string; name: string };
  receptionSymptoms: string | null;
  consultation: {
    complaints: string | null;
    diagnosis: string | null;
    advice: string | null;
    followUpDate: string | null;
    amended: boolean;
  };
  prescription: Array<{
    lineNo?: number;
    medicineName: string;
    dose: string;
    frequency: string;
    duration: string;
  }>;
  tests: Array<{ name: string; status: string }>;
  /** Pen writing as strokes, only for the blocks that were written with the pen. */
  ink: Partial<Record<'complaints' | 'diagnosis' | 'advice', InkDoc>>;
};

/** Path of our own route handler (called from the browser). */
export const visitSummaryRoute = (patientId: string, visitId: string): string =>
  `/api/staff/patients/${encodeURIComponent(patientId)}/visits/${encodeURIComponent(visitId)}/summary`;
