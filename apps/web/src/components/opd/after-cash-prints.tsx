'use client';

import { Printer } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';
import { printDirect } from '@/lib/print/direct-print';

const copy = staffCopy.opd.afterCash;

export type AfterCashItem = {
  key: string;
  title: string;
  detail: string;
  /** The page that is printed (loaded in a hidden frame, no preview page). */
  path: string;
};

/**
 * The prints after Take cash: one row per document with its own Print button, and Print all. Printing is direct:
 * the page is printed from a hidden frame, so no preview page opens in the app.
 */
export function AfterCashPrints({ items }: { items: readonly AfterCashItem[] }) {
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function one(item: AfterCashItem): Promise<boolean> {
    const result = await printDirect(item.path);
    if (result.ok) {
      setSent((prev) => new Set(prev).add(item.key));
      setFailed(false);
    } else {
      setFailed(true);
    }
    return result.ok;
  }

  async function all() {
    setBusy(true);
    // one after the other, so the printer gets them in order
    for (const item of items) {
      if (!(await one(item))) {
        break;
      }
    }
    setBusy(false);
  }

  return (
    <section className="after-cash-card" aria-labelledby="after-cash-print-title">
      <div className="after-cash-head">
        <div>
          <h2 id="after-cash-print-title" className="type-section-title">
            {copy.printTitle}
          </h2>
          <p className="type-small text-muted-foreground">{copy.printHint}</p>
        </div>
        <Button type="button" disabled={busy} onClick={() => void all()}>
          <Printer aria-hidden="true" className="size-4" />
          {copy.printAll.replace('{n}', String(items.length))}
        </Button>
      </div>
      <ul className="after-cash-list">
        {items.map((item) => (
          <li key={item.key} className="after-cash-row" data-testid={`after-cash-${item.key}`}>
            <div className="after-cash-what">
              <span className="type-label-strong">{item.title}</span>
              <span className="type-small text-muted-foreground">{item.detail}</span>
            </div>
            <div className="after-cash-state">
              {sent.has(item.key) ? (
                <span className="type-small text-muted-foreground" role="status">
                  {copy.sent}
                </span>
              ) : null}
              <Button
                type="button"
                variant="outline"
                aria-label={copy.printOne.replace('{what}', item.title)}
                disabled={busy}
                onClick={() => void one(item)}
              >
                {copy.print}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {failed ? (
        <p role="alert" className="type-small text-destructive">
          {staffCopy.opd.tabs.printError}
        </p>
      ) : null}
      <p className="type-small text-muted-foreground">{copy.printLater}</p>
    </section>
  );
}
