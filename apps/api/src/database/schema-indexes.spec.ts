import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { createPgClient } from './db-test.util';
import { prepareTestEnv } from './hospital-test-kit';

prepareTestEnv();

/**
 * The indexes Prisma cannot write in schema.prisma: partial (WHERE ...) and expression indexes. They live only in
 * the migration SQL, and `prisma migrate diff` does not see them, so it never proposes to drop them. A new one is
 * added here by name; a plain index is declared in schema.prisma instead.
 */
const SQL_ONLY_INDEXES = [
  'audit_logs_tenant_request_idx',
  'bills_one_consultation_per_visit_key',
  'bills_pending_dues_idx',
  'branches_access_code_normalized_uidx',
  'branches_one_main_per_hospital_uidx',
  'consultation_note_inks_history_uq',
  'consultation_note_inks_live_uq',
  'consultations_inbox_idx',
  'doctor_fees_branch_lookup_idx',
  'doctor_fees_scope_from_key',
  'hq_activity_log_request_idx',
  'import_batches_active_file_uidx',
  'ipd_admissions_one_active_key',
  'ipd_bed_assignments_open_admission_key',
  'ipd_bed_assignments_open_bed_key',
  'ipd_beds_number_key',
  'ipd_cancel_requests_one_waiting_key',
  'ipd_cancel_requests_one_waiting_order_key',
  'ipd_charges_daily_key',
  'ipd_charges_order_key',
  'ipd_charges_tally_key',
  'ipd_room_categories_name_key',
  'ipd_visiting_doctors_phone_key',
  'ipd_visiting_logins_doctor_key',
  'ipd_visiting_logins_user_key',
  'ipd_wards_name_key',
  'ledger_entries_applied_key',
  'ledger_entries_one_charge_key',
  'ledger_entries_payment_key',
  'medicines_missing_gst_idx',
  'opd_visits_report_review_once_key',
  'opd_visits_token_key',
  'patient_registration_fees_active_key',
  'patients_tenant_id_lower_name_pattern_idx',
  'pharmacy_business_profiles_branch_key',
  'pharmacy_business_profiles_default_key',
  'pharmacy_counters_name_key',
  'pharmacy_customers_name_idx',
  'pharmacy_customers_patient_key',
  'pharmacy_customers_staff_key',
  'pharmacy_customers_walkin_phone_key',
  'pharmacy_ledger_entries_one_charge_key',
  'pharmacy_ledger_entries_payment_key',
  'pharmacy_offer_targets_category_key',
  'pharmacy_offer_targets_medicine_key',
  'pharmacy_offers_active_idx',
  'pharmacy_offers_coupon_key',
  'pharmacy_opening_imports_posted_key',
  'pharmacy_purchase_order_lines_medicine_key',
  'pharmacy_return_refunds_shift_idx',
  'pharmacy_sale_lines_price_change_idx',
  'pharmacy_sale_payments_receipt_idx',
  'pharmacy_sale_payments_shift_idx',
  'pharmacy_sales_customer_idx',
  'pharmacy_sales_patient_idx',
  'pharmacy_sales_prescription_idx',
  'pharmacy_shifts_one_open_per_counter',
  'pharmacy_shifts_one_open_per_user',
  'pharmacy_stock_audits_open_key',
  'pharmacy_stock_batches_in_stock_idx',
  'print_library_assignments_logo_key',
  'print_library_assignments_template_key',
  'print_library_templates_name_key',
  'print_templates_scope_doc_key',
  'print_values_scope_key_key',
  'radiology_report_notices_unseen_idx',
  'radiology_reports_one_current_key',
  'stored_images_doctor_idx',
  'stored_images_one_current_idx',
  'users_indigo_hq_user_key',
];

describe('schema.prisma declares the indexes of the migrations', () => {
  jest.setTimeout(120_000);
  const apiRoot = path.resolve(__dirname, '../..');

  /** What `prisma migrate dev` would propose against the migrated test database. Read only. */
  function proposedSql(): string {
    const url = process.env.DATABASE_URL_OWNER_TEST ?? '';
    if (new URL(url).pathname !== '/hospigo_test') throw new Error('only hospigo_test');
    const cli = require.resolve('prisma/build/index.js', { paths: [apiRoot] });
    const run = spawnSync(
      process.execPath,
      [
        cli,
        'migrate',
        'diff',
        '--from-config-datasource',
        '--to-schema',
        'prisma/schema.prisma',
        '--script',
      ],
      // the config reads DATABASE_URL_OWNER, and an already set value wins over .env
      { cwd: apiRoot, env: { ...process.env, DATABASE_URL_OWNER: url }, encoding: 'utf8' },
    );
    if (run.status !== 0) throw new Error('prisma migrate diff failed');
    return run.stdout;
  }

  it('would drop or rename no index, and drop no column default', () => {
    const sql = proposedSql();
    // the diff ran: the foreign keys that are only in SQL are still proposed (a known, separate gap)
    expect(sql).toContain('-- DropForeignKey');
    expect(sql.match(/(DROP INDEX|ALTER INDEX|CREATE (UNIQUE )?INDEX|DROP DEFAULT)[^\n]*/g)).toBe(
      null,
    );
  });

  it('every partial or expression index is on the list above', async () => {
    const db = createPgClient('owner');
    await db.connect();
    try {
      const { rows } = await db.query<{ name: string }>(
        `SELECT i.relname AS name
           FROM pg_index x
           JOIN pg_class i ON i.oid = x.indexrelid
           JOIN pg_namespace n ON n.oid = i.relnamespace
          WHERE n.nspname = 'public' AND (x.indpred IS NOT NULL OR x.indexprs IS NOT NULL)`,
      );
      expect(rows.map((r) => r.name).sort()).toEqual([...SQL_ONLY_INDEXES].sort());
    } finally {
      await db.end();
    }
  });
});
