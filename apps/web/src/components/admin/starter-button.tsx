'use client';

import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';
import { runStarter } from '@/lib/indigo/library';
import { fill } from '@/lib/opd/clinical-format';

/** The starter masters (payment modes, vitals fields, number series, ...), safe to press twice. */
export function StarterButton({ hospitalId }: { hospitalId: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function run() {
    setBusy(true);
    setMessage(null);
    const result = await runStarter(hospitalId);
    setBusy(false);
    setMessage(
      result.ok
        ? {
            ok: true,
            text: fill(staffCopy.setup.starterDone, {
              created: String(result.data.created.length),
              kept: String(result.data.kept.length),
            }),
          }
        : { ok: false, text: staffCopy.setup.starterFailed },
    );
  }

  return (
    <div className="flex flex-col gap-[var(--space-1)]">
      <p className="type-small font-medium">{staffCopy.setup.starterHeading}</p>
      <p className="type-small text-muted-foreground">{staffCopy.setup.starterHint}</p>
      <div className="flex flex-wrap items-center gap-[var(--space-2)]">
        <Button type="button" variant="outline" disabled={busy} onClick={() => void run()}>
          {busy ? staffCopy.setup.starterRunning : staffCopy.setup.starterRun}
        </Button>
        {message ? <Alert tone={message.ok ? 'success' : 'danger'}>{message.text}</Alert> : null}
      </div>
    </div>
  );
}
