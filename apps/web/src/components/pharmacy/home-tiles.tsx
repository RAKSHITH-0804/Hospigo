import Link from 'next/link';
import type { ReactNode } from 'react';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import type { HomeSummary } from '@/lib/pharmacy/billing-types';
import { timeText } from '@/lib/pharmacy/billing-format';
import { pharmacyTabHref } from '@/lib/pharmacy/tab-link';

const copy = staffCopy.pharmacy.billing.home;

type Tile = {
  key: string;
  label: string;
  value: ReactNode;
  hint?: string;
  href?: string;
  tone?: 'navy' | 'blue';
};

function TileView({ tile }: { tile: Tile }) {
  const body = (
    <>
      <span className="pb-tile-label">{tile.label}</span>
      <span className="pb-tile-value">{tile.value}</span>
      {tile.hint ? <span className="pb-tile-hint">{tile.hint}</span> : null}
    </>
  );
  if (tile.href) {
    return (
      <Link
        href={tile.href}
        className="pb-tile"
        data-tone={tile.tone}
        data-testid={`pb-tile-${tile.key}`}
      >
        {body}
      </Link>
    );
  }
  return (
    <div className="pb-tile" data-tone={tile.tone} data-testid={`pb-tile-${tile.key}`}>
      {body}
    </div>
  );
}

/**
 * The numbers on the Pharmacy home, from GET /pharmacy/home-summary. A block the API did not send (the person may not see
 * it) gets no tile; every tile links to the list behind it only when the person has that list. Real numbers only.
 */
export function PharmacyHomeTiles({
  summary,
  tabs,
}: {
  summary: HomeSummary;
  /** The tabs the person has: a tile links only to one of them. */
  tabs: readonly string[];
}) {
  const link = (tab: string) => (tabs.includes(tab) ? pharmacyTabHref(tab) : undefined);
  const tiles: Tile[] = [];
  if (summary.sales) {
    tiles.push({
      key: 'sales',
      label: copy.salesToday,
      value: formatPaise(summary.sales.totalPaise),
      hint: copy.salesHint.replace('{bills}', String(summary.sales.bills)),
      href: link('bills'),
      tone: 'navy',
    });
    tiles.push({
      key: 'returned',
      label: copy.returnedToday,
      value: formatPaise(summary.sales.returnedPaise),
      hint: copy.returnedHint,
      href: link('returns'),
    });
  }
  if (summary.dues) {
    tiles.push({
      key: 'dues',
      label: copy.dues,
      value: formatPaise(summary.dues.duePaise),
      hint: copy.duesHint.replace('{customers}', String(summary.dues.customers)),
      href: link('dues'),
    });
  }
  if (summary.stock) {
    tiles.push({
      key: 'low',
      label: copy.lowStock,
      value: summary.stock.lowStock,
      hint: copy.lowStockHint,
      href: link('stock'),
    });
    tiles.push({
      key: 'near',
      label: copy.nearExpiry,
      value: summary.stock.nearExpiry,
      hint: copy.nearExpiryHint.replace('{days}', String(summary.stock.soonDays)),
      href: link('stock'),
    });
  }
  if (summary.missingGst !== undefined) {
    tiles.push({
      key: 'gst',
      label: copy.missingGst,
      value: summary.missingGst,
      hint: copy.missingGstHint,
      href: link('medicines'),
      tone: summary.missingGst > 0 ? 'blue' : undefined,
    });
  }
  if (summary.myShift !== undefined) {
    tiles.push({
      key: 'shift',
      label: copy.myShift,
      value: summary.myShift ? copy.myShiftOpen : copy.myShiftNone,
      hint: summary.myShift
        ? copy.myShiftHint.replace('{time}', timeText(summary.myShift.openedAt))
        : undefined,
      href: link('shifts'),
    });
  }
  if (summary.openShifts !== undefined) {
    tiles.push({
      key: 'open',
      label: copy.openShifts,
      value: summary.openShifts,
      hint: copy.openShiftsHint,
      href: link('shifts'),
    });
  }
  if (tiles.length === 0) return null;
  return (
    <section aria-label={copy.tilesLabel} className="pb-tile-grid">
      {tiles.map((t) => (
        <TileView key={t.key} tile={t} />
      ))}
    </section>
  );
}
