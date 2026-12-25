import fs from 'node:fs';
import path from 'node:path';

/**
 * SAFETY-NET: scan apps/api/src excluding the database module, seeds, and specs.
 *
 * - set_config and PrismaService: forbidden everywhere scanned — NO allowlist.
 * - $transaction: also hard-forbidden (TenantDb owns transactions).
 * - $queryRaw / $executeRaw: allowlisted by exact path only (must run on a TenantDb tx).
 */
const RAW_SQL_ALLOWLIST = new Map<string, string>([
  [
    'modules/mail/mail.processor.ts',
    "Activation and reset mails: FOR KEY SHARE lock of the person's row (tenant and id filtered) while the link is written, values as parameters, on a TenantDb tx",
  ],
  [
    'modules/staff/account-guard.ts',
    "Staff and role writes: one advisory lock per hospital, one per person while sign-in links are written or cancelled, and the FOR UPDATE lock of the person's row (tenant and id filtered), values as parameters, on the caller TenantDb tx",
  ],
  [
    'modules/indigo/hq-activity.service.ts',
    'HQ activity log: one call of the hq_activity_feed function through the HQ login (HqPrismaService, not a hospital transaction); the function can only return who, hospital, module, action, kind, result and time; values as parameters',
  ],
  [
    'modules/pharmacy-billing/pharmacy-dashboard.service.ts',
    'Pharmacy dashboard: three grouped reads (low stock, expiring batches, top sellers) filtered by tenant and branch, values as parameters, on the TenantDb tx; read only',
  ],
  [
    'modules/pharmacy-billing/pharmacy-reports.service.ts',
    'Pharmacy reports: grouped reads with the totals computed in SQL, tenant and branch filtered, values as parameters, on the TenantDb tx',
  ],
  [
    'modules/pharmacy-billing/pharmacy-shifts.service.ts',
    'Pharmacy shifts: the row lock of a shift while it closes and the expected amounts per payment mode, tenant filtered, values as parameters',
  ],
  [
    'modules/pharmacy-billing/pharmacy-returns.service.ts',
    'Pharmacy returns: the row lock of the original bill (SELECT ... FOR UPDATE, tenant, branch and id filtered), values as parameters',
  ],
  [
    'modules/pharmacy-billing/pharmacy-discounts.ts',
    'Pharmacy offers: the row lock of an offer (SELECT ... FOR UPDATE, tenant and id filtered) while its limits are counted, values as parameters',
  ],
  [
    'modules/pharmacy-billing/pharmacy-credit.service.ts',
    'Pharmacy dues: grouped reads of what customers owe and the FOR UPDATE lock of their open bills, tenant, branch and customer filtered, values as parameters',
  ],
  [
    'modules/pharmacy-billing/pharmacy-sales.service.ts',
    'Pharmacy counter: medicine search, bill list and customer dues sums, tenant and branch filtered, values as parameters, on the TenantDb tx',
  ],
  [
    'modules/pharmacy-billing/pharmacy-medicine-billing.service.ts',
    'Pharmacy alert lists (low stock, near expiry, missing GST): grouped reads, tenant and branch filtered, values as parameters, on the TenantDb tx',
  ],
  [
    'modules/pharmacy-billing/pharmacy-numbering.ts',
    'Pharmacy numbers: one INSERT ... ON CONFLICT upsert of the per-profile counter on the caller TenantDb tx, values as parameters',
  ],
  [
    'modules/indigo/hq-print.service.ts',
    'HQ reads the Super Admin list through the fixed SECURITY DEFINER function hq_list_superadmins (to find the technical owner for the tenant door), values bound as parameters',
  ],
  [
    'modules/indigo/hq-monitoring.service.ts',
    'HQ monitoring and Super Admin reset call fixed SECURITY DEFINER functions (counts only, list and reset of Super Admins) through the HQ login, values bound as parameters',
  ],
  [
    'modules/pharmacy-stock/engine/stock-engine.service.ts',
    'Stock engine: batch row locks (FOR UPDATE, first expiry first), on-hand sums and the reconcile view read, all on the caller TenantDb tx, tenant and branch filtered, values as parameters',
  ],
  [
    'modules/pharmacy-stock/pharmacy-stock-api.service.ts',
    'Stock overview (one grouped read of medicines and batches, tenant and branch filtered, values as parameters) on the TenantDb tx, so row level security applies',
  ],
  [
    'modules/imports/opening-stock.service.ts',
    'Opening stock import: locks the import row (SELECT ... FOR UPDATE, tenant, branch and id filtered, values as parameters) on the caller TenantDb tx, so row level security applies',
  ],
  [
    'modules/pharmacy-transfers/pharmacy-transfers.service.ts',
    'Stock transfer confirmation: locks the transfer row (SELECT ... FOR UPDATE, tenant, id and receiving branch filtered, values as parameters) on the caller TenantDb tx, so row level security applies',
  ],
  [
    'modules/pharmacy-purchase-orders/pharmacy-purchase-orders.service.ts',
    'Purchase orders: the order number counter (one INSERT ... ON CONFLICT upsert per hospital and year) and the order row lock (SELECT ... FOR UPDATE, tenant, branch and id filtered), values as parameters, on the caller TenantDb tx, so row level security applies',
  ],
  [
    'modules/pharmacy-stock-actions/pharmacy-stock-actions.service.ts',
    'Stock audit list: one grouped count of the lines of the audits on the page (tenant filtered, ids and tenant as parameters) on the caller TenantDb tx, so row level security applies',
  ],
  [
    'modules/pharmacy-prescriptions/pharmacy-prescriptions.service.ts',
    'Prescription inbox: one read of consultations, visits, patients and the line states with every filter and the paging in SQL (tenant and branch filtered, all values as parameters, search by strpos so there are no wildcards), on the caller TenantDb tx, so row level security applies',
  ],
  [
    'modules/pharmacy-stock/engine/stock-locks.ts',
    'One advisory lock per hospital, branch and medicine on the caller TenantDb tx (transaction scoped, released at commit)',
  ],
  [
    'modules/indigo/indigo-console.service.ts',
    'Onboarding calls the fixed hq_create_first_superadmin function through the HQ login, values bound as parameters',
  ],
  [
    'modules/patients/uhid.service.ts',
    'UHID counter bump uses $executeRaw/$queryRaw on TenantDb tx',
  ],
  [
    'modules/patients/patients.service.ts',
    'Name-prefix search and duplicate lookup use $queryRaw on TenantDb tx',
  ],
  [
    'modules/numbering/number-series.service.ts',
    'Bill/receipt/refund counter bump uses $executeRaw/$queryRaw on caller tx',
  ],
  [
    'modules/numbering/token-counter.service.ts',
    'Token counter bump uses $executeRaw/$queryRaw on caller tx',
  ],
  [
    'modules/imports/import-batch.service.ts',
    'Batch row lock uses $queryRaw FOR UPDATE on TenantDb tx',
  ],
  [
    'modules/imports/imports.service.ts',
    'Import batch reads and the one-at-a-time lock use $queryRaw on TenantDb tx, tenant filtered, values as parameters',
  ],
  [
    'modules/opd-prices/prices.service.ts',
    'Price list (lateral joins, tenant filtered) and the FOR UPDATE row locks use $queryRaw on TenantDb tx, values as parameters',
  ],
  [
    'modules/ipd/ipd-procedures.service.ts',
    'Procedure items: the FOR UPDATE row lock of the item (tenant and id filtered, values as parameters) before a rename, price or move, on the caller TenantDb tx; a lighter lock would let a first use slip past the rename check',
  ],
  [
    'modules/ipd/ipd-cancel-requests.service.ts',
    'Cancellation requests: the row lock of the admission (tenant and id filtered, values as parameters) before an approve or decline, on the caller TenantDb tx; it locks an ended admission without updating it',
  ],
  [
    'modules/opd-clinical/clinical-visit.ts',
    'Visit row lock (SELECT ... FOR UPDATE, filtered by tenant, branch and doctor) on the caller TenantDb tx',
  ],
  [
    'modules/opd-reports/daily-collection.service.ts',
    'Read-only day totals (sums and counts, tenant and branch filtered, values as parameters) on the TenantDb tx, so row level security applies',
  ],
  [
    'modules/patient-auth/patient-auth.service.ts',
    'OTP attempt/consume + request invalidate+insert use $queryRaw/$executeRaw on PatientPrisma (global tables)',
  ],
]);

const HARD_FORBIDDEN = [
  { name: 'PrismaService', re: /\bPrismaService\b/ },
  { name: 'set_config', re: /set_config\s*\(/ },
  { name: '$transaction', re: /\$transaction\s*\(/ },
];

const RAW_SQL_PATTERNS = [
  { name: '$queryRaw', re: /\$queryRaw/ },
  { name: '$executeRaw', re: /\$executeRaw/ },
];

function walk(dir: string, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'generated' || ent.name === 'node_modules' || ent.name === 'database') {
        continue;
      }
      walk(full, out);
    } else if (ent.isFile() && ent.name.endsWith('.ts') && !ent.name.endsWith('.spec.ts')) {
      out.push(full);
    }
  }
  return out;
}

describe('TenantDb safety-net scan', () => {
  it('forbids PrismaService, set_config, and $transaction with no allowlist', () => {
    const srcRoot = path.resolve(__dirname, '..');
    const files = walk(srcRoot);
    const violations: string[] = [];

    for (const abs of files) {
      const rel = path.relative(srcRoot, abs).split(path.sep).join('/');
      const text = fs.readFileSync(abs, 'utf8');
      for (const pattern of HARD_FORBIDDEN) {
        if (pattern.re.test(text)) {
          violations.push(`${rel} matched ${pattern.name}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('allows $queryRaw/$executeRaw only on exact allowlisted paths', () => {
    const srcRoot = path.resolve(__dirname, '..');
    const files = walk(srcRoot);
    const violations: string[] = [];

    for (const abs of files) {
      const rel = path.relative(srcRoot, abs).split(path.sep).join('/');
      if (RAW_SQL_ALLOWLIST.has(rel)) {
        continue;
      }
      const text = fs.readFileSync(abs, 'utf8');
      for (const pattern of RAW_SQL_PATTERNS) {
        if (pattern.re.test(text)) {
          violations.push(`${rel} matched ${pattern.name}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('raw-SQL allowlist entries each exist and have a comment reason', () => {
    for (const [file, reason] of RAW_SQL_ALLOWLIST) {
      expect(reason.trim().length).toBeGreaterThan(5);
      const abs = path.resolve(__dirname, '..', file);
      expect(fs.existsSync(abs)).toBe(true);
    }
  });
});
