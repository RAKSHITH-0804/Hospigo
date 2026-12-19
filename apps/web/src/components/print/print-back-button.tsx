'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';

/**
 * A Back button for a print page that was opened on its own (not inside the hidden print frame, where
 * nobody can press it). It goes to the page the person came from.
 */
export function PrintBackButton() {
  const [alone, setAlone] = useState(false);
  useEffect(() => setAlone(window.self === window.top), []);
  if (!alone) {
    return null;
  }
  return (
    <Button
      type="button"
      variant="outline"
      className="no-print"
      onClick={() => window.history.back()}
    >
      {staffCopy.back}
    </Button>
  );
}
