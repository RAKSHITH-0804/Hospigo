'use client';

import * as navigation from 'next/navigation';
import { staffCopy } from '@/config/staff-copy';

/** Small workspace label above the page title (design: "PHARMACY", "PATIENTS", ...). */
/** Always defined in the app; the fallback keeps page specs that mock next/navigation working. */
const usePath: () => string | null = navigation.usePathname ?? (() => null);

/** `title`: the page title next to it; when the label says the same, it is not shown a second time. */
export function WorkspaceEyebrow({ title }: { title?: string }) {
  const pathname = usePath() ?? '';
  const hit = staffCopy.workspaceLabels.find(
    (w) => pathname === w.prefix || pathname.startsWith(`${w.prefix}/`),
  );
  if (!hit) return null;
  if (title && title.trim().toLowerCase() === hit.label.trim().toLowerCase()) return null;
  return <p className="page-eyebrow no-print">{hit.label}</p>;
}
