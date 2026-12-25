import { Alert } from '@/components/ui/alert';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CollectionReport } from '@/components/opd/collection-report';
import { buttonVariants } from '@/components/ui/button';
import { BILLING_MODULE, MONEY_MODULES } from '@/config/billing';
import { opdWebConfig } from '@/config/opd';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { parseReportQuery, queryParams, reportHref, todayIn } from '@/lib/opd/reports';
import type { DailyCollectionReport, ReportFilterOptions } from '@/lib/opd/reports-types';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { cn } from '@/lib/utils';

const copy = staffCopy.opd.reports;

export const metadata: Metadata = { title: staffCopy.pageTitles.opdReports };

const API_REPORT = '/opd/reports/daily-collection';
const API_FILTERS = '/opd/reports/filters';

/**
 * Daily collection report for Admins (opd.reports.read). The day, the branch and the filters come
 * from the address bar; the lists of the dropdowns come from the API. The API decides what may be
 * seen (a branch the person may not report on is refused there) and what is a real value.
 */
export default async function CollectionReportPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission('opd.reports.read');
  // Billing, and any one module that takes money (OPD off does not close the report)
  const modules = (session.enabledModules ?? []).map((m) => m.code);
  if (!modules.includes(BILLING_MODULE) || !MONEY_MODULES.some((code) => modules.includes(code))) {
    redirect(`${sessionConfig.homeHospital}?notice=module-unavailable`);
  }
  const today = todayIn(opdWebConfig.reportTimeZone);
  const query = parseReportQuery((await searchParams) ?? {}, today);

  const [options, result] = await Promise.all([
    fetchStaffOnServer<ReportFilterOptions>(API_FILTERS),
    fetchStaffOnServer<DailyCollectionReport>(API_REPORT, Object.fromEntries(queryParams(query))),
  ]);

  if (options.status !== 'ok' || result.status !== 'ok') {
    const failed = options.status !== 'ok' ? options : result;
    const message =
      failed.status === 'invalid'
        ? copy.invalidQuery
        : failed.status === 'forbidden' && query.branch
          ? copy.scopeForbidden
          : errorMessageFor(serverErrorCode(failed as Parameters<typeof serverErrorCode>[0]));
    return (
      <div className="section-stack content-container-inner">
        <p className="type-label-strong">{copy.loadErrorTitle}</p>
        <Alert tone="danger">{message}</Alert>
        <Link
          href={reportHref({ date: today, branch: null, filters: {} })}
          className={cn(buttonVariants({ variant: 'outline' }), 'touch-target w-fit')}
        >
          {copy.backToBranch}
        </Link>
      </div>
    );
  }

  return (
    <CollectionReport
      report={result.data}
      options={options.data}
      query={query}
      today={today}
      weekStart={opdWebConfig.calendarWeekStart}
    />
  );
}
