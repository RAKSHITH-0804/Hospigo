import type { ReactNode } from 'react';
import { Activity, BarChart3, ReceiptText, Users } from 'lucide-react';
import { EmptyState } from '@/components/states/empty-state';
import { ReportActions, ReportToolbar } from '@/components/opd/report-toolbar';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { StatCard } from '@/components/ui/stat-card';
import { StatRow } from '@/components/ui/stat-row';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import type { ReportQuery } from '@/lib/opd/reports';
import type {
  CollectionRow,
  DailyCollectionReport,
  ReportFilterOptions,
} from '@/lib/opd/reports-types';
import { billTypeLabel } from '@/lib/opd/bill-type-label';
import { TableFit } from '@/components/ui/table-fit';

const copy = staffCopy.opd.reports;

function billTypeName(row: CollectionRow): string {
  return billTypeLabel(row.key, row.name);
}

const NO_DEPARTMENT_KEY = '(none)';

function departmentName(row: CollectionRow): string {
  return row.key === NO_DEPARTMENT_KEY ? copy.noDepartment : row.name;
}

function TestsTable({ rows }: { rows: DailyCollectionReport['byTest'] }) {
  if (rows.length === 0) {
    return null;
  }
  return (
    <section className="report-section tone-orange" aria-label={copy.byTest}>
      <h2 className="type-heading font-semibold">{copy.byTest}</h2>
      <p className="type-small text-muted-foreground">{copy.testsNote}</p>
      <TableFit className="report-table-wrap table-fit">
        <table className="report-table">
          <thead>
            <tr>
              <th scope="col">{copy.colTest}</th>
              <th scope="col">{copy.colTestCount}</th>
              <th scope="col" className="report-amount">
                {copy.colTestAmount}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.key}-${row.name}`}>
                <th scope="row" data-label={copy.colTest}>
                  {row.name}
                </th>
                <td data-label={copy.colTestCount}>{row.count}</td>
                <td className="report-amount" data-label={copy.colTestAmount}>
                  {formatPaise(row.billedPaise)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFit>
    </section>
  );
}

function RowsTable({
  tone = 'tone-blue',
  title,
  rows,
  showVisits,
  nameOf,
  footer,
}: {
  /** Notes about this table, inside its panel. */
  footer?: ReactNode;
  title: string;
  rows: CollectionRow[];
  showVisits?: boolean;
  nameOf?: (row: CollectionRow) => string;
  tone?: string;
}) {
  if (rows.length === 0) {
    return null;
  }
  return (
    <section
      className={`report-section ${tone}${showVisits ? ' billing-wide-table' : ''}`}
      aria-label={title}
    >
      <h2 className="type-heading font-bold">{title}</h2>
      <TableFit className="report-table-wrap table-fit">
        <table className="report-table">
          <thead>
            <tr>
              <th scope="col">{copy.colName}</th>
              {showVisits ? <th scope="col">{copy.colVisits}</th> : null}
              <th scope="col">{copy.colPayments}</th>
              <th scope="col">{copy.colRefunds}</th>
              <th scope="col" className="report-amount">
                {copy.colCollected}
              </th>
              <th scope="col" className="report-amount">
                {copy.colRefunded}
              </th>
              <th scope="col" className="report-amount">
                {copy.colNet}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" data-label={copy.colName}>
                  {nameOf ? nameOf(row) : row.name}
                </th>
                {showVisits ? <td data-label={copy.colVisits}>{row.visits ?? 0}</td> : null}
                <td data-label={copy.colPayments}>{row.payments}</td>
                <td data-label={copy.colRefunds}>{row.refunds}</td>
                <td className="report-amount" data-label={copy.colCollected}>
                  {formatPaise(row.collectedPaise)}
                </td>
                <td className="report-amount" data-label={copy.colRefunded}>
                  {formatPaise(row.refundedPaise)}
                </td>
                <td className="report-amount" data-label={copy.colNet}>
                  {formatPaise(row.netPaise)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFit>
      {footer}
    </section>
  );
}

const money = staffCopy.billingArea.collection;

/** Deposits taken and returned on the day, and what can still be returned now. Nothing where there are none. */
function DepositTiles({ deposits }: { deposits: DailyCollectionReport['deposits'] }) {
  if (!deposits) return null;
  const { takenPaise, returnedPaise, heldNowPaise } = deposits;
  if (takenPaise === 0 && returnedPaise === 0 && heldNowPaise === 0) return null;
  return (
    <Panel table title={money.depositsTitle} className="billing-deposits">
      <StatRow>
        <StatCard
          money
          testId="deposits-taken"
          tone="green"
          icon={<ReceiptText />}
          label={money.depositsTaken}
          value={formatPaise(takenPaise)}
          hint={money.depositsNoteDay}
        />
        <StatCard
          money
          testId="deposits-returned"
          tone="rose"
          icon={<Activity />}
          label={money.depositsReturned}
          value={formatPaise(returnedPaise)}
          hint={money.depositsNoteDay}
        />
        <StatCard
          money
          testId="deposits-held-now"
          tone="violet"
          icon={<BarChart3 />}
          label={money.depositsHeldNow}
          value={formatPaise(heldNowPaise)}
          hint={money.depositsNoteNow}
        />
      </StatRow>
      <p className="type-small text-muted-foreground">{money.depositsRule}</p>
    </Panel>
  );
}

function LeftOutNote({ reason }: { reason: string }) {
  return (
    <p className="type-label-strong" data-testid="pharmacy-left-out">
      {money.leftOut[reason]}
    </p>
  );
}

/** The pharmacy money on its own: never mixed into the rows above, which are checked against another ledger. */
function PharmacySection({ block }: { block: NonNullable<DailyCollectionReport['pharmacy']> }) {
  if (block.status === 'LEFT_OUT') {
    return (
      <Panel table label={money.pharmacyTitle}>
        <LeftOutNote reason={block.reason} />
      </Panel>
    );
  }
  const { ledger } = block;
  const notes = (
    <>
      <p className="type-small text-muted-foreground">{money.pharmacyNote}</p>
      {ledger.matches === false ? (
        <p role="alert" className="type-label text-destructive">
          {money.pharmacyLedgerBad}
        </p>
      ) : (
        <p className="type-small text-muted-foreground">
          {ledger.matches === null ? money.pharmacyLedgerFiltered : money.pharmacyLedgerOk}
        </p>
      )}
    </>
  );
  return (
    <div className="billing-pharmacy" data-testid="pharmacy-block">
      {block.byMode.length === 0 ? (
        <Panel table label={money.pharmacyTitle}>
          <p className="type-label text-muted-foreground">{money.pharmacyNone}</p>
          {notes}
        </Panel>
      ) : (
        <RowsTable
          title={money.pharmacyTitle}
          rows={block.byMode}
          tone="tone-orange"
          footer={notes}
        />
      )}
    </div>
  );
}

const OVERALL_LINES = ['CONSULTATION', 'INVESTIGATION', 'IPD_DEPOSIT'] as const;

/** Each source of money and the total the API worked out. */
function OverallTable({ report }: { report: DailyCollectionReport }) {
  const { overall, pharmacy } = report;
  if (!overall || !pharmacy) return null;
  const leftOut = pharmacy.status === 'LEFT_OUT';
  const lines = OVERALL_LINES.flatMap((key) => {
    const row = report.byBillType.find((r) => r.key === key);
    return row ? [{ key: key as string, ...pick(row) }] : [];
  });
  if (pharmacy.status === 'INCLUDED') {
    lines.push({ key: 'PHARMACY', ...pick(pharmacy) });
  }
  return (
    <>
      {pharmacy.status === 'LEFT_OUT' ? <LeftOutNote reason={pharmacy.reason} /> : null}
      <TableFit className="report-table-wrap table-fit">
        <table className="report-table">
          <thead>
            <tr>
              <th scope="col">{money.colSource}</th>
              <th scope="col" className="report-amount">
                {copy.colCollected}
              </th>
              <th scope="col" className="report-amount">
                {copy.colRefunded}
              </th>
              <th scope="col" className="report-amount">
                {copy.colNet}
              </th>
            </tr>
          </thead>
          <tbody>
            {[...lines, { key: 'TOTAL', ...pick(overall) }].map((line) => (
              <tr key={line.key} data-testid={`overall-${line.key}`}>
                <th scope="row" data-label={money.colSource}>
                  {line.key !== 'TOTAL'
                    ? money.lines[line.key]
                    : leftOut
                      ? money.totalLeftOut
                      : money.total}
                </th>
                <td className="report-amount" data-label={copy.colCollected}>
                  {formatPaise(line.collectedPaise)}
                </td>
                <td className="report-amount" data-label={copy.colRefunded}>
                  {formatPaise(line.refundedPaise)}
                </td>
                <td className="report-amount" data-label={copy.colNet}>
                  {formatPaise(line.netPaise)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFit>
    </>
  );
}

/** The heading of the per source table, only where that table is shown. */
function sourceTitle({ overall, pharmacy }: DailyCollectionReport): string | undefined {
  if (!overall || !pharmacy) return undefined;
  return pharmacy.status === 'LEFT_OUT' ? money.overallTitleLeftOut : money.overallTitle;
}

const pick = (r: { collectedPaise: number; refundedPaise: number; netPaise: number }) => ({
  collectedPaise: r.collectedPaise,
  refundedPaise: r.refundedPaise,
  netPaise: r.netPaise,
});

/**
 * The daily collection report (server component; the page fetches it, the toolbar above it is the
 * only client part). Money is shown from whole paise; refunds have their own column and tile and
 * are never mixed into "collected". With a filter on, every table shows only what matches it.
 */
export function CollectionReport({
  report,
  options,
  query,
  today,
  weekStart,
}: {
  report: DailyCollectionReport;
  options: ReportFilterOptions;
  query: ReportQuery;
  today: string;
  weekStart: number;
}) {
  const { totals, counts, pharmacy } = report;
  const showVisits = counts.visits !== null;
  const pharmacyMoved =
    pharmacy?.status === 'INCLUDED' && (pharmacy.payments > 0 || pharmacy.refunds > 0);
  const empty =
    totals.payments === 0 && totals.refunds === 0 && (counts.visits ?? 0) === 0 && !pharmacyMoved;
  const branchNames = report.branches.map((b) => b.name).join(', ');
  const choices = chosenLabels(query, options);

  return (
    <div className="section-stack content-container-inner report-root billing-collection">
      <div className="no-print">
        <PageHeader
          title={money.title}
          description={copy.description}
          actions={<ReportActions query={query} withoutPharmacy={!!pharmacy} />}
        />
      </div>

      <p className="report-print-title type-heading font-semibold">
        {fill(copy.printedFor, { date: report.date })}
      </p>

      {empty ? null : (
        <StatRow layout="stacked">
          <StatCard
            money
            testId="tile-collected"
            tone="green"
            icon={<ReceiptText />}
            label={copy.collected}
            value={formatPaise(totals.collectedPaise)}
            hint={fill(copy.payments, { count: totals.payments })}
          />
          <StatCard
            money
            testId="tile-refunded"
            tone="rose"
            icon={<Activity />}
            label={copy.refunded}
            value={formatPaise(totals.refundedPaise)}
            hint={fill(copy.refundsCount, { count: totals.refunds })}
          />
          <StatCard
            money
            testId="tile-net"
            tone="green"
            icon={<BarChart3 />}
            label={copy.net}
            value={formatPaise(totals.netPaise)}
            hint={fill(copy.bills, { count: counts.bills })}
          />
          {showVisits ? (
            <StatCard
              layout="stacked"
              testId="tile-visits"
              tone="blue"
              icon={<Users />}
              label={copy.visits}
              value={counts.visits!}
              hint={fill(copy.visitsCancelled, { count: counts.visitsCancelled ?? 0 })}
            />
          ) : null}
        </StatRow>
      )}

      <Panel
        table
        title={empty ? undefined : sourceTitle(report)}
        label={copy.filtersAria}
        className="billing-source"
      >
        <ReportToolbar query={query} options={options} today={today} weekStart={weekStart} />
        <p className="type-small text-muted-foreground">
          {fill(copy.covers, { branches: branchNames })} ·{' '}
          {fill(copy.timezone, { timezone: report.timezone })}
        </p>
        {choices.length > 0 ? (
          <p className="type-label-strong" data-testid="showing-only">
            {fill(copy.showing, { choices: choices.join(' · ') })}
          </p>
        ) : null}
        {query.filters.test ? (
          <p className="type-small text-muted-foreground">{copy.testFilterNote}</p>
        ) : null}

        {empty ? (
          <EmptyState title={copy.emptyTitle} description={copy.emptyDescription} />
        ) : (
          <>
            <OverallTable report={report} />
            {report.ledger.matches === null ? (
              <p className="type-small text-muted-foreground" data-testid="ledger-filtered">
                {copy.ledgerFiltered}
              </p>
            ) : report.ledger.matches ? (
              <p className="type-small text-muted-foreground" data-testid="ledger-ok">
                {copy.ledgerOk}
              </p>
            ) : (
              <p role="alert" className="type-label text-destructive" data-testid="ledger-bad">
                {copy.ledgerBad}
              </p>
            )}
          </>
        )}
      </Panel>

      <div className="report-sections">
        {empty ? null : (
          <>
            <RowsTable title={copy.byMode} rows={report.byMode} tone="tone-green" />
            <RowsTable
              title={copy.byDoctor}
              rows={report.byDoctor}
              showVisits={showVisits}
              tone="tone-blue"
            />
            <RowsTable
              title={copy.byDepartment}
              rows={report.byDepartment}
              nameOf={departmentName}
              tone="tone-violet"
            />
            <RowsTable
              title={copy.byBillType}
              rows={report.byBillType}
              nameOf={billTypeName}
              tone="tone-teal"
            />
            {report.combined ? (
              <RowsTable title={copy.byBranch} rows={report.byBranch} showVisits={showVisits} />
            ) : null}
            <TestsTable rows={report.byTest} />
          </>
        )}
        {/* outside the "nothing this day" choice: money held now does not depend on the day */}
        <DepositTiles deposits={report.deposits} />
        {/* left out: the reason sits beside the total; here only when there is no total table */}
        {pharmacy && (pharmacy.status === 'INCLUDED' || empty || !report.overall) ? (
          <PharmacySection block={pharmacy} />
        ) : null}
      </div>
    </div>
  );
}

/** The words of the filters that are on ("Sunita Deshpande", "UPI"), for the line under the toolbar. */
function chosenLabels(query: ReportQuery, options: ReportFilterOptions): string[] {
  const out: string[] = [];
  const f = query.filters;
  if (f.doctor) {
    out.push(options.doctors.find((d) => d.code === f.doctor)?.name ?? f.doctor);
  }
  if (f.paymentMode) {
    out.push(options.paymentModes.find((m) => m.code === f.paymentMode)?.name ?? f.paymentMode);
  }
  if (f.department) {
    out.push(f.department === NO_DEPARTMENT_KEY ? copy.noDepartment : f.department);
  }
  if (f.billType) {
    out.push(billTypeLabel(f.billType));
  }
  if (f.test) {
    out.push(options.tests.find((t) => t.code === f.test)?.name ?? f.test);
  }
  return out;
}
