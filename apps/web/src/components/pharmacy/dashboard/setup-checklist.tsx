'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { staffCopy } from '@/config/staff-copy';
import { cn } from '@/lib/utils';

const copy = staffCopy.pharmacy.dashboard.setup;

/** The steps are open on their own while fewer than this many are done. */
const COLLAPSE_FROM = 3;
const STORAGE_PREFIX = 'hospigo.pharmacy-setup-dismissed';

export type SetupStep = { key: string; done: boolean; href: string | null };

/** What was dismissed: the set of steps done at that moment. A step that changes brings the card back. */
const signatureOf = (steps: readonly SetupStep[]) =>
  steps
    .filter((s) => s.done)
    .map((s) => s.key)
    .join(',');

function readDismissed(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeDismissed(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode or storage full: the card simply stays for this visit */
  }
}

/**
 * "Set up your pharmacy": a compact card. One header line (title, progress, Show/Hide steps, Dismiss for now),
 * a thin bar, and the steps in two columns when open. Open by itself while fewer than three steps are done.
 * Dismiss hides it on this device until a step changes. Gone for good when all steps are done. Only step
 * names are stored (no personal data).
 */
export function SetupChecklist({
  steps,
  scope,
}: {
  steps: readonly SetupStep[];
  /** Keeps the dismissal apart per branch. */
  scope: string;
}) {
  const total = steps.length;
  const done = steps.filter((s) => s.done).length;
  const signature = signatureOf(steps);
  const storageKey = `${STORAGE_PREFIX}:${scope}`;
  const [open, setOpen] = useState(done < COLLAPSE_FROM);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setDismissed(readDismissed(storageKey) === signature);
  }, [storageKey, signature]);

  if (done >= total || dismissed) return null;

  return (
    <section className="pd-setup-card" aria-labelledby="pd-setup-title" data-testid="pd-setup">
      <div className="pd-setup-head">
        <h2 id="pd-setup-title" className="type-label-strong">
          {copy.title}
        </h2>
        <span className="type-label-strong" data-testid="pd-setup-progress-text">
          {copy.progress.replace('{done}', String(done)).replace('{total}', String(total))}
        </span>
        <div className="pd-setup-bar">
          <Progress value={done} max={total} label={copy.progressLabel} />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={open}
          aria-controls="pd-setup-steps"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? copy.hideSteps : copy.showSteps}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            writeDismissed(storageKey, signature);
            setDismissed(true);
          }}
        >
          {copy.dismiss}
        </Button>
      </div>
      {open ? (
        <ol id="pd-setup-steps" className="pd-setup-steps">
          {steps.map((step, index) => (
            <li
              key={step.key}
              className={cn('pd-setup-step', step.done && 'is-done')}
              data-testid={`pd-step-${step.key}`}
              data-done={step.done ? 'true' : 'false'}
            >
              <span className="pd-step-mark" aria-hidden="true">
                {step.done ? '✓' : index + 1}
              </span>
              <span className="pd-step-text type-label">{copy.steps[step.key] ?? step.key}</span>
              {!step.done && step.href ? (
                <Link href={step.href} className={buttonVariants({ variant: 'link', size: 'sm' })}>
                  {copy.start}
                </Link>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
