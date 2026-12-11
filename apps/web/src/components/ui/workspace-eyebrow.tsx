'use client';

import * as navigation from 'next/navigation';
import { staffCopy } from '@/config/staff-copy';

/** Small workspace label above the page title (design: "PHARMACY", "PATIENTS", ...). */
/** Always defined in the app; the fallback keeps page specs that mock next/navigation working. */
const usePath: () => string | null = navigation.usePathname ?? (() => null);

export function WorkspaceEyebrow() {
  const pathname = usePath() ?? '';
  const hit = staffCopy.workspaceLabels.find(
    (w) => pathname === w.prefix || pathname.startsWith(`${w.prefix}/`),
  );
  if (!hit) return null;
  return <p className="page-eyebrow no-print">{hit.label}</p>;
}
