/**
 * A doctor's name as shown in the Pharmacy. Staff names are stored as typed ("Dr. Farhana Sheikh" or "Farhana
 * Sheikh"), so the title is added only when the name does not already start with one (no "Dr Dr. Farhana Sheikh").
 */
export function doctorLabel(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') return trimmed;
  return /^dr\b\.?/i.test(trimmed) ? trimmed : `Dr. ${trimmed}`;
}
