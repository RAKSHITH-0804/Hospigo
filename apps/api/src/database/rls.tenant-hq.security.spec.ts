import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import type { Client } from 'pg';
import { StockEngine } from '../modules/pharmacy-stock/engine/stock-engine.service';
import { createOwnerPrisma, createPgClient, GLOBAL_TABLES, withTenant } from './db-test.util';

loadEnv({ path: path.resolve(__dirname, '../../../../.env') });

type Priv = { select: boolean; insert: boolean; update: boolean; delete: boolean };

/**
 * Explicit HQ table privilege map.
 * Any future clinical or patient table must NOT be added to this map.
 */
const HQ_ALLOWED: Record<string, Priv> = {
  hospitals: { select: true, insert: true, update: true, delete: true },
  branches: { select: true, insert: true, update: true, delete: true },
  hospital_module_subscriptions: { select: true, insert: true, update: true, delete: true },
  // Step 2.1e: the Indigo console reads the module catalog (global, no hospital data).
  modules: { select: true, insert: false, update: false, delete: false },
  branch_modules: { select: true, insert: true, update: true, delete: true },
  // Narrow first-SuperAdmin needs: HQ may append audit only; user/role writes go through SECURITY DEFINER.
  audit_logs: { select: false, insert: true, update: false, delete: false },
  // Step 6a-1 / 6b: HQ auth tables only (no clinical widening).
  hq_users: { select: true, insert: true, update: true, delete: false },
  hq_auth_sessions: { select: true, insert: true, update: true, delete: true },
  hq_auth_action_tokens: { select: true, insert: true, update: true, delete: false },
  // Step 2.1b: Indigo access. The HQ login reads and appends the access log (never changes it).
  hq_user_hospitals: { select: true, insert: true, update: false, delete: true },
  indigo_access_log: { select: true, insert: true, update: false, delete: false },
  hq_user_permissions: { select: true, insert: true, update: false, delete: true },
  hq_activity_log: { select: true, insert: true, update: false, delete: false },
  // Batch 3: the profile photo of an HQ person (column-limited update, never delete).
  hq_user_photos: { select: true, insert: true, update: false, delete: false },
  // Step 2.1f: the Indigo template library, its assignments and the terminology overrides.
  print_library_templates: { select: true, insert: true, update: true, delete: false },
  print_library_logos: { select: true, insert: true, update: false, delete: false },
  print_library_assignments: { select: true, insert: true, update: false, delete: true },
  terminology_overrides: { select: true, insert: true, update: true, delete: true },
};

const INSERT_REFUSAL_TABLES = [
  'branches',
  'users',
  'roles',
  'role_assignments',
  'user_branches',
  'branch_modules',
  'hospital_module_subscriptions',
  'audit_logs',
  'hospital_settings',
] as const;

function newId(): string {
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

async function listTenantTables(client: Client): Promise<string[]> {
  const result = await client.query<{ relname: string }>(`
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relrowsecurity = true
      AND c.relforcerowsecurity = true
    ORDER BY 1
  `);
  return result.rows.map((r) => r.relname).filter((name) => !GLOBAL_TABLES.has(name));
}

async function tableHasColumn(client: Client, table: string, column: string): Promise<boolean> {
  const r = await client.query(
    `
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2
    `,
    [table, column],
  );
  return (r.rowCount ?? 0) > 0;
}

describe('Tenant isolation + HQ security (hospigo_test only)', () => {
  const prisma = createOwnerPrisma();
  let tenantA: string;
  let tenantB: string;
  let branchA: string;
  let branchB: string;
  let moduleId: string;
  /** Subscribed on B, no branch_modules row (branch_modules INSERT probe). */
  let moduleIdForBranchInsert: string;
  /** Not subscribed on B (hospital_module_subscriptions INSERT probe). */
  let moduleIdForSubInsert: string;
  let permissionId: string;
  /** Sample row ids on tenant B, keyed by table name. */
  const sampleB: Record<string, string> = {};
  let superHospitalId: string;
  let inactiveHospitalId: string;
  let suspendedHospitalId: string;
  let raceHospitalId: string;

  beforeAll(async () => {
    const stamp = Date.now();
    const hospitalA = await prisma.hospital.create({
      data: {
        code: `ISO_A_${stamp}`,
        name: 'Isolation A',
        isTest: true,
        branches: {
          create: { code: 'MAIN', name: 'Main', isMain: true, accessCode: `iso-a-${stamp}` },
        },
      },
      include: { branches: true },
    });
    const hospitalB = await prisma.hospital.create({
      data: {
        code: `ISO_B_${stamp}`,
        name: 'Isolation B',
        isTest: true,
        branches: {
          create: { code: 'MAIN', name: 'Main', isMain: true, accessCode: `iso-b-${stamp}` },
        },
      },
      include: { branches: true },
    });
    tenantA = hospitalA.id;
    tenantB = hospitalB.id;
    branchA = hospitalA.branches[0]!.id;
    branchB = hospitalB.branches[0]!.id;
    sampleB.hospitals = tenantB;
    sampleB.branches = branchB;

    const module = await prisma.module.create({
      data: { code: `ISO_M_${stamp}`, name: 'Isolation Module' },
    });
    moduleId = module.id;
    const moduleBranchInsert = await prisma.module.create({
      data: { code: `ISO_MB_${stamp}`, name: 'Isolation Module Branch Insert' },
    });
    moduleIdForBranchInsert = moduleBranchInsert.id;
    const moduleSubInsert = await prisma.module.create({
      data: { code: `ISO_MS_${stamp}`, name: 'Isolation Module Sub Insert' },
    });
    moduleIdForSubInsert = moduleSubInsert.id;

    const permission = await prisma.permission.create({
      data: { code: `ISO_P_${stamp}`, description: 'isolation' },
    });
    permissionId = permission.id;

    const setting = await prisma.hospitalSetting.create({
      data: {
        tenantId: tenantB,
        key: `iso_key_${stamp}`,
        value: { ok: true },
        effectiveFrom: new Date(),
      },
    });
    sampleB.hospital_settings = setting.id;

    const sub = await prisma.hospitalModuleSubscription.create({
      data: { tenantId: tenantB, moduleId },
    });
    sampleB.hospital_module_subscriptions = sub.id;
    await prisma.hospitalModuleSubscription.create({
      data: { tenantId: tenantB, moduleId: moduleIdForBranchInsert },
    });

    const bm = await prisma.branchModule.create({
      data: { tenantId: tenantB, branchId: branchB, moduleId },
    });
    sampleB.branch_modules = bm.id;

    const role = await prisma.role.create({
      data: {
        tenantId: tenantB,
        code: `ISO_ROLE_${stamp}`,
        name: 'Isolation Role',
      },
    });
    sampleB.roles = role.id;

    const rp = await prisma.rolePermission.create({
      data: { tenantId: tenantB, roleId: role.id, permissionId },
    });
    sampleB.role_permissions = rp.id;

    const user = await prisma.user.create({
      data: {
        tenantId: tenantB,
        code: `ISO_U_${stamp}`,
        email: `iso_u_${stamp}@example.test`,
        displayName: 'Isolation User',
        passwordHash: 'test-hash-not-a-secret',
      },
    });
    sampleB.users = user.id;

    const ub = await prisma.userBranch.create({
      data: { tenantId: tenantB, userId: user.id, branchId: branchB },
    });
    sampleB.user_branches = ub.id;

    const assignment = await prisma.roleAssignment.create({
      data: {
        tenantId: tenantB,
        userId: user.id,
        roleId: role.id,
        scopeType: 'HOSPITAL',
      },
    });
    sampleB.role_assignments = assignment.id;

    const rab = await prisma.roleAssignmentBranch.create({
      data: {
        tenantId: tenantB,
        assignmentId: assignment.id,
        branchId: branchB,
      },
    });
    sampleB.role_assignment_branches = rab.id;

    const audit = await prisma.auditLog.create({
      data: {
        tenantId: tenantB,
        action: 'ISO_SAMPLE',
        entityType: 'test',
        entityId: user.id,
      },
    });
    sampleB.audit_logs = audit.id;

    const authSession = await prisma.authSession.create({
      data: {
        tenantId: tenantB,
        userId: user.id,
        branchId: branchB,
        tokenHash: `sample-hash-${stamp}`,
        familyId: `family-${stamp}`,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });
    sampleB.auth_sessions = authSession.id;

    const actionToken = await prisma.authActionToken.create({
      data: {
        tenantId: tenantB,
        userId: user.id,
        purpose: 'PASSWORD_RESET',
        tokenHash: `sample-action-hash-${stamp}`,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
    sampleB.auth_action_tokens = actionToken.id;

    // Hospital with SUPER_ADMIN role ready for first-SuperAdmin (no assignment yet).
    const superHospital = await prisma.hospital.create({
      data: {
        code: `ISO_SA_${stamp}`,
        name: 'SuperAdmin Target',
        isTest: true,
        status: 'ACTIVE',
        branches: {
          create: { code: 'MAIN', name: 'Main', isMain: true, accessCode: `iso-sa-${stamp}` },
        },
        roles: {
          create: {
            code: 'SUPER_ADMIN',
            name: 'Super Admin',
            isSystem: true,
          },
        },
      },
    });
    superHospitalId = superHospital.id;

    const inactive = await prisma.hospital.create({
      data: {
        code: `ISO_IN_${stamp}`,
        name: 'Inactive Target',
        isTest: true,
        status: 'INACTIVE',
        isActive: false,
        branches: {
          create: { code: 'MAIN', name: 'Main', isMain: true, accessCode: `iso-in-${stamp}` },
        },
        roles: {
          create: {
            code: 'SUPER_ADMIN',
            name: 'Super Admin',
            isSystem: true,
          },
        },
      },
    });
    inactiveHospitalId = inactive.id;

    const suspended = await prisma.hospital.create({
      data: {
        code: `ISO_SU_${stamp}`,
        name: 'Suspended Target',
        isTest: true,
        status: 'SUSPENDED',
        isActive: true,
        branches: {
          create: { code: 'MAIN', name: 'Main', isMain: true, accessCode: `iso-su-${stamp}` },
        },
        roles: {
          create: {
            code: 'SUPER_ADMIN',
            name: 'Super Admin',
            isSystem: true,
          },
        },
      },
    });
    suspendedHospitalId = suspended.id;

    const raceHospital = await prisma.hospital.create({
      data: {
        code: `ISO_RC_${stamp}`,
        name: 'Race Target',
        isTest: true,
        status: 'ACTIVE',
        branches: {
          create: { code: 'MAIN', name: 'Main', isMain: true, accessCode: `iso-rc-${stamp}` },
        },
        roles: {
          create: {
            code: 'SUPER_ADMIN',
            name: 'Super Admin',
            isSystem: true,
          },
        },
      },
    });
    raceHospitalId = raceHospital.id;

    // Samples for Step 3b-1 tenant tables (picked up by the full-table isolation loop).
    const catalog = await prisma.patientFieldCatalog.upsert({
      where: { key: 'name' },
      create: {
        key: 'name',
        defaultLabel: 'Full name',
        dataType: 'TEXT',
        canDisable: false,
        alwaysRequired: true,
      },
      update: {},
    });
    const fieldSetting = await prisma.patientFieldSetting.create({
      data: {
        tenantId: tenantB,
        catalogKey: catalog.key,
        isEnabled: true,
        isRequired: true,
        label: catalog.defaultLabel,
        sortOrder: 0,
      },
    });
    sampleB.patient_field_settings = fieldSetting.id;

    const customField = await prisma.patientCustomField.create({
      data: {
        tenantId: tenantB,
        code: `cf_${stamp}`,
        label: 'Custom',
        dataType: 'TEXT',
      },
    });
    sampleB.patient_custom_fields = customField.id;

    const option = await prisma.patientCustomFieldOption.create({
      data: {
        tenantId: tenantB,
        fieldId: customField.id,
        label: 'Opt',
        sortOrder: 1,
      },
    });
    sampleB.patient_custom_field_options = option.id;

    const patient = await prisma.patient.create({
      data: {
        tenantId: tenantB,
        uhid: `ISOUHID${stamp}`,
        registeredBranchId: branchB,
        name: 'Isolation Patient',
        createdBy: sampleB.users,
      },
    });
    sampleB.patients = patient.id;

    const cfv = await prisma.patientCustomFieldValue.create({
      data: {
        tenantId: tenantB,
        patientId: patient.id,
        fieldId: customField.id,
        valueText: 'x',
      },
    });
    sampleB.patient_custom_field_values = cfv.id;

    const ident = await prisma.patientIdentifier.create({
      data: {
        tenantId: tenantB,
        patientId: patient.id,
        identifierType: 'TEST',
        valueEncrypted: Buffer.from('x'),
        valueHash: `hash_${stamp}`,
        last4: '0000',
      },
    });
    sampleB.patient_identifiers = ident.id;

    const uhidCfg = await prisma.uhidFormatConfig.create({
      data: {
        tenantId: tenantB,
        effectiveFrom: new Date('2000-01-01T00:00:00.000Z'),
        resetRule: 'NEVER',
        fyStartMonth: 4,
        timezone: 'Asia/Kolkata',
        createdBy: sampleB.users,
        blocks: {
          create: [
            { position: 1, blockType: 'FIXED_TEXT', textValue: 'X' },
            { position: 2, blockType: 'RUNNING_NUMBER', minWidth: 3 },
          ],
        },
      },
      include: { blocks: true },
    });
    sampleB.uhid_format_configs = uhidCfg.id;
    sampleB.uhid_format_blocks = uhidCfg.blocks[0]!.id;

    await prisma.uhidCounter.create({
      data: { tenantId: tenantB, periodYear: 0, lastNumber: 0n },
    });
    sampleB.uhid_counters = 'composite';

    // Samples for Step 3b-2 import tables.
    const importType = await prisma.importType.upsert({
      where: { code: `ISO_IMP_${stamp}` },
      create: { code: `ISO_IMP_${stamp}`, name: 'Isolation import type' },
      update: {},
    });
    const batch = await prisma.importBatch.create({
      data: {
        tenantId: tenantB,
        importTypeId: importType.id,
        branchId: branchB,
        templateVersion: '1',
        fileStorageKey: `tenants/${tenantB}/imports/iso.xlsx`,
        fileSha256: `sha_iso_${stamp}`,
        fileNameOriginal: 'iso.xlsx',
        createdBy: sampleB.users,
      },
    });
    sampleB.import_batches = batch.id;
    const batchRow = await prisma.importBatchRow.create({
      data: {
        tenantId: tenantB,
        batchId: batch.id,
        rowNumber: 1,
        matchKey: 'CODE1',
        rawValues: { code: 'CODE1' },
      },
    });
    sampleB.import_batch_rows = batchRow.id;
    const iex = await prisma.importException.create({
      data: {
        tenantId: tenantB,
        batchId: batch.id,
        rowId: batchRow.id,
        reasonCode: 'UNMATCHED',
        message: 'no match',
      },
    });
    sampleB.import_exceptions = iex.id;

    // Samples for Phase 2 Step 2 OPD masters (picked up by the full-table isolation loop).
    const doctorUser = await prisma.user.create({
      data: {
        tenantId: tenantB,
        code: `ISO_DR_${stamp}`,
        email: `iso_dr_${stamp}@example.test`,
        displayName: 'Isolation Doctor',
        passwordHash: 'test-hash-not-a-secret',
      },
    });
    const doctorProfile = await prisma.doctorProfile.create({
      data: {
        tenantId: tenantB,
        userId: doctorUser.id,
        code: `ISO_DR_${stamp}`,
        availabilityOn: true,
        active: true,
      },
    });
    sampleB.doctor_profiles = doctorProfile.id;

    const timing = await prisma.doctorTiming.create({
      data: {
        tenantId: tenantB,
        doctorProfileId: doctorProfile.id,
        branchId: branchB,
        weekday: 1,
        startTime: new Date(Date.UTC(1970, 0, 1, 9, 0, 0, 0)),
        endTime: new Date(Date.UTC(1970, 0, 1, 17, 0, 0, 0)),
      },
    });
    sampleB.doctor_timings = timing.id;

    const leave = await prisma.doctorLeave.create({
      data: {
        tenantId: tenantB,
        doctorProfileId: doctorProfile.id,
        fromDate: new Date('2030-01-01T00:00:00.000Z'),
        toDate: new Date('2030-01-02T00:00:00.000Z'),
        reason: 'iso',
      },
    });
    sampleB.doctor_leave = leave.id;

    // Step 8c: a leave request of the sample doctor of hospital B.
    const leaveRequest = await prisma.doctorLeaveRequest.create({
      data: {
        tenantId: tenantB,
        doctorProfileId: doctorProfile.id,
        fromDate: new Date('2030-02-01T00:00:00.000Z'),
        toDate: new Date('2030-02-02T00:00:00.000Z'),
        requestedBy: sampleB.users,
      },
    });
    sampleB.doctor_leave_requests = leaveRequest.id;

    const chargeItem = await prisma.chargeItem.create({
      data: {
        tenantId: tenantB,
        code: `ISO_CI_${stamp}`,
        name: 'Isolation charge',
        kind: 'REGISTRATION',
      },
    });
    sampleB.charge_items = chargeItem.id;

    const chargePrice = await prisma.chargeItemPrice.create({
      data: {
        tenantId: tenantB,
        chargeItemId: chargeItem.id,
        amountPaise: 100,
        effectiveFrom: new Date('2020-01-01T00:00:00.000Z'),
        createdBy: sampleB.users,
      },
    });
    sampleB.charge_item_prices = chargePrice.id;

    const doctorFee = await prisma.doctorFee.create({
      data: {
        tenantId: tenantB,
        doctorProfileId: doctorProfile.id,
        visitType: 'NEW',
        amountPaise: 200,
        effectiveFrom: new Date('2020-01-01T00:00:00.000Z'),
        createdBy: sampleB.users,
      },
    });
    sampleB.doctor_fees = doctorFee.id;

    const medicine = await prisma.medicine.create({
      data: {
        tenantId: tenantB,
        code: `ISO_MED_${stamp}`,
        name: 'Isolation medicine',
      },
    });
    sampleB.medicines = medicine.id;

    // Pharmacy P1-1: the branch subset of the medicine list.
    const branchMedicine = await prisma.pharmacyBranchMedicine.create({
      data: { tenantId: tenantB, branchId: branchB, medicineId: medicine.id, enabled: false },
    });
    sampleB.pharmacy_branch_medicines = branchMedicine.id;

    // Pharmacy P1-2: the supplier master.
    const supplier = await prisma.pharmacySupplier.create({
      data: { tenantId: tenantB, code: `ISO_SUP_${stamp}`, name: 'Isolation supplier' },
    });
    sampleB.pharmacy_suppliers = supplier.id;

    // Radiology R1: the kinds of scan, the scan profile, a contrast item and one count move.
    sampleB.radiology_hospital_modalities = (
      await prisma.radiologyHospitalModality.create({
        data: { tenantId: tenantB, modality: 'XRAY', changedBy: 'iso' },
      })
    ).id;
    const scan = await prisma.chargeItem.create({
      data: {
        tenantId: tenantB,
        code: `ISO_SCAN_${stamp}`,
        name: 'Isolation scan',
        kind: 'INVESTIGATION',
        category: 'RADIOLOGY',
        modality: 'XRAY',
      },
    });
    sampleB.radiology_scan_profiles = (
      await prisma.radiologyScanProfile.create({
        data: { tenantId: tenantB, chargeItemId: scan.id, contrastPossible: true },
      })
    ).id;
    const consumable = await prisma.radiologyConsumable.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        code: `ISO_CON_${stamp}`,
        name: 'Isolation contrast',
        kind: 'CONTRAST',
        unit: 'BOTTLE',
        onHand: 3,
      },
    });
    sampleB.radiology_consumables = consumable.id;
    sampleB.radiology_consumable_moves = (
      await prisma.radiologyConsumableMove.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          consumableId: consumable.id,
          moveType: 'OPENING',
          delta: 3,
          balanceAfter: 3,
          createdBy: sampleB.users,
        },
      })
    ).id;

    // Pharmacy P1-4a: the hospital's Pharmacy settings.
    sampleB.pharmacy_settings = (
      await prisma.pharmacySettings.create({ data: { tenantId: tenantB, expiringSoonDays: 45 } })
    ).id;

    // Pharmacy P1-3: a goods receipt with one line, its batch and its movement (made by the engine itself).
    const stockMedicine = await prisma.medicine.create({
      data: {
        tenantId: tenantB,
        code: `ISO_STK_${stamp}`,
        name: 'Isolation stock medicine',
        unitsPerPack: 10,
      },
    });
    const received = await prisma.$transaction((tx) =>
      new StockEngine().receiveGoods(
        tx,
        { tenantId: tenantB, branchId: branchB, userId: sampleB.users, today: '2026-12-04' },
        {
          supplierId: supplier.id,
          supplierInvoiceNo: `ISO-${stamp}`,
          receivedDate: '2026-12-01',
          idempotencyKey: `iso-grn-${stamp}-key`,
          lines: [
            {
              medicineId: stockMedicine.id,
              batchNumber: `ISO${stamp}`.toUpperCase(),
              expiryDate: '2030-12-31',
              enteredUnit: 'PACK',
              enteredQuantity: 3,
              freeQuantity: 0,
              enteredPricePaise: 1000,
              mrpPerPackPaise: 2000,
            },
          ],
        },
      ),
    );
    sampleB.pharmacy_goods_receipts = received.receipt.id;
    sampleB.pharmacy_goods_receipt_lines = (
      await prisma.pharmacyGoodsReceiptLine.findFirstOrThrow({
        where: { receiptId: received.receipt.id },
      })
    ).id;
    sampleB.pharmacy_stock_batches = received.lines[0]!.batchId;
    sampleB.pharmacy_stock_movements = received.lines[0]!.movementId;

    // Pharmacy P1c(b): an opening-stock import with one row.
    const openingImport = await prisma.pharmacyOpeningImport.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        fileName: 'opening.xlsx',
        fileSha256: 'a'.repeat(64),
        totalRows: 1,
        errorRows: 1,
        createdBy: sampleB.users,
      },
    });
    sampleB.pharmacy_opening_imports = openingImport.id;
    sampleB.pharmacy_opening_import_rows = (
      await prisma.pharmacyOpeningImportRow.create({
        data: {
          tenantId: tenantB,
          importId: openingImport.id,
          rowNumber: 2,
          raw: {},
          errorCode: 'MEDICINE_NOT_FOUND',
          errorField: 'code',
        },
      })
    ).id;

    const vitals = await prisma.vitalsField.create({
      data: {
        tenantId: tenantB,
        code: `ISO_VF_${stamp}`,
        name: 'Isolation vital',
        unit: 'u',
        valueKind: 'NUMBER',
        displayOrder: 1,
      },
    });
    sampleB.vitals_fields = vitals.id;

    const payMode = await prisma.paymentMode.create({
      data: {
        tenantId: tenantB,
        code: `ISO_PM_${stamp}`,
        name: 'Isolation pay',
        requiresReference: false,
      },
    });
    sampleB.payment_modes = payMode.id;

    const opdSettings = await prisma.opdSettings.create({
      data: { tenantId: tenantB },
    });
    sampleB.opd_settings = opdSettings.id;

    const series = await prisma.numberSeriesSettings.create({
      data: {
        tenantId: tenantB,
        series: 'BILL',
        format: [
          { type: 'FINANCIAL_YEAR', style: 'SHORT' },
          { type: 'SEPARATOR', text: '/' },
          { type: 'RUNNING', width: 5 },
        ],
        resetRule: 'FINANCIAL_YEAR',
        fyStartMonth: 4,
      },
    });
    sampleB.number_series_settings = series.id;

    await prisma.numberSeries.create({
      data: {
        tenantId: tenantB,
        series: 'BILL',
        periodYear: 0,
        lastNumber: 0n,
      },
    });
    sampleB.number_series = 'composite';

    await prisma.tokenCounter.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        tokenDate: new Date('2030-01-01T00:00:00.000Z'),
        lastToken: 0,
      },
    });
    sampleB.token_counters = 'composite';

    // Step 4a: visits and money (bill + lines + registration record + payment in ONE transaction,
    // because the database checks "bill equals lines" at commit; the ledger row comes from triggers).
    const money = await prisma.$transaction(async (tx) => {
      const visit = await tx.opdVisit.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          patientId: sampleB.patients!,
          doctorProfileId: sampleB.doctor_profiles!,
          visitType: 'NEW',
          visitDate: new Date('2030-01-01T00:00:00.000Z'),
          createdBy: sampleB.users,
        },
      });
      const bill = await tx.bill.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          visitId: visit.id,
          billType: 'CONSULTATION',
          billNumber: `ISO_BILL_${stamp}`,
          subtotalPaise: 1100,
          totalPaise: 1100,
          idempotencyKey: `ISO_BILL_KEY_${stamp}`,
          createdBy: sampleB.users,
        },
      });
      await tx.billLine.create({
        data: {
          tenantId: tenantB,
          billId: bill.id,
          lineNo: 1,
          kind: 'CONSULTATION',
          doctorFeeId: sampleB.doctor_fees!,
          codeSnapshot: 'CONS',
          descriptionSnapshot: 'Consultation',
          unitPricePaise: 1000,
          lineTotalPaise: 1000,
        },
      });
      const regLine = await tx.billLine.create({
        data: {
          tenantId: tenantB,
          billId: bill.id,
          lineNo: 2,
          kind: 'REGISTRATION',
          chargeItemId: sampleB.charge_items!,
          codeSnapshot: 'REG',
          descriptionSnapshot: 'Registration',
          unitPricePaise: 100,
          lineTotalPaise: 100,
        },
      });
      const fee = await tx.patientRegistrationFee.create({
        data: { tenantId: tenantB, patientId: sampleB.patients!, billLineId: regLine.id },
      });
      const receipt = await tx.receipt.create({
        data: {
          tenantId: tenantB,
          billId: bill.id,
          branchId: branchB,
          receiptNumber: `ISO_RCPT_${stamp}`,
          totalPaise: 1100,
          issuedBy: sampleB.users,
          idempotencyKey: `ISO_RCPT_KEY_${stamp}`,
        },
      });
      const payment = await tx.payment.create({
        data: {
          tenantId: tenantB,
          billId: bill.id,
          branchId: branchB,
          receiptId: receipt.id,
          paymentModeId: sampleB.payment_modes!,
          amountPaise: 1100,
          receivedBy: sampleB.users,
          idempotencyKey: `ISO_PAY_KEY_${stamp}`,
        },
      });
      return { visit, bill, regLine, fee, payment, receipt };
    });
    sampleB.opd_visits = money.visit.id;
    sampleB.bills = money.bill.id;
    sampleB.bill_lines = money.regLine.id;
    sampleB.patient_registration_fees = money.fee.id;
    sampleB.payments = money.payment.id;
    sampleB.receipts = money.receipt.id;

    // Step 5a: the clinical rows of the same visit (note, vitals, prescription, addendum). The visit
    // walks WAITING -> IN_CONSULTATION -> COMPLETED the way the API does it.
    const doctorUserId = (
      await prisma.doctorProfile.findUniqueOrThrow({ where: { id: sampleB.doctor_profiles! } })
    ).userId;
    const vitalsField = await prisma.vitalsField.findUniqueOrThrow({
      where: { id: sampleB.vitals_fields! },
    });
    await prisma.opdVisit.update({
      where: { id: money.visit.id },
      data: {
        status: 'WAITING',
        tokenDate: new Date('2030-01-01T00:00:00.000Z'),
        tokenNo: 1,
        queuedAt: new Date(),
      },
    });
    await prisma.opdVisit.update({
      where: { id: money.visit.id },
      data: { status: 'IN_CONSULTATION', consultationStartedAt: new Date() },
    });
    const note = await prisma.consultation.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        visitId: money.visit.id,
        doctorProfileId: sampleB.doctor_profiles!,
        diagnosis: 'ISO diagnosis',
      },
    });
    sampleB.consultations = note.id;
    // a pen-writing sample of the note, made while the note is still a draft (a completed note's ink is frozen)
    const noteInk = await prisma.consultationNoteInk.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        consultationId: note.id,
        visitId: money.visit.id,
        field: 'SYMPTOMS',
        strokes: { v: 1, width: 1, height: 1, strokes: [] },
      },
    });
    sampleB.consultation_note_inks = noteInk.id;
    const reading = await prisma.visitVitals.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        visitId: money.visit.id,
        vitalsFieldId: vitalsField.id,
        version: 1,
        fieldCode: vitalsField.code,
        fieldName: vitalsField.name,
        unit: vitalsField.unit,
        valueKind: vitalsField.valueKind,
        ...(vitalsField.valueKind === 'NUMBER' ? { valueNumber: 72 } : { valueText: 'normal' }),
        recordedBy: sampleB.users,
      },
    });
    sampleB.visit_vitals = reading.id;
    const item = await prisma.prescriptionItem.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        visitId: money.visit.id,
        consultationId: note.id,
        lineNo: 1,
        medicineId: medicine.id,
        medicineName: medicine.name,
        isUnlisted: false,
        dose: '1 tablet',
        frequency: 'twice a day',
        duration: '5 days',
      },
    });
    sampleB.prescription_items = item.id;

    // Pharmacy P2a(a): a mark on that prescription line and a view-log row.
    sampleB.pharmacy_rx_line_states = (
      await prisma.pharmacyRxLineState.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          prescriptionItemId: item.id,
          state: 'NOT_TAKEN',
          markedBy: sampleB.users,
        },
      })
    ).id;
    sampleB.pharmacy_rx_view_log = (
      await prisma.pharmacyRxViewLog.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          viewerUserId: sampleB.users,
          consultationId: note.id,
          patientId: sampleB.patients!,
          action: 'OPEN',
        },
      })
    ).id;

    // Pharmacy P1c(a): a transfer between two branches of B (made by the engine), one line, and a notice.
    const eastB = await prisma.branch.create({
      data: { tenantId: tenantB, code: 'EAST', name: 'East', accessCode: `iso-b-east-${stamp}` },
    });
    const sourceBatch = await prisma.pharmacyStockBatch.findFirstOrThrow({
      where: { tenantId: tenantB },
    });
    const transfer = await prisma.pharmacyTransfer.create({
      data: {
        tenantId: tenantB,
        fromBranchId: branchB,
        toBranchId: eastB.id,
        sentBy: sampleB.users,
        idempotencyKey: `iso-transfer-${stamp}-key`,
        requestHash: 'h'.repeat(64),
      },
    });
    sampleB.pharmacy_transfers = transfer.id;
    sampleB.pharmacy_transfer_lines = (
      await prisma.pharmacyTransferLine.create({
        data: {
          tenantId: tenantB,
          transferId: transfer.id,
          lineNo: 1,
          medicineId: sourceBatch.medicineId,
          sourceBatchId: sourceBatch.id,
          batchNumber: sourceBatch.batchNumber,
          expiryDate: sourceBatch.expiryDate,
          unitsPerPack: sourceBatch.unitsPerPack,
          costPerPackPaise: sourceBatch.costPerPackPaise,
          mrpPerPackPaise: sourceBatch.mrpPerPackPaise,
          quantitySent: 1,
        },
      })
    ).id;
    sampleB.pharmacy_notices = (
      await prisma.pharmacyNotice.create({
        data: { tenantId: tenantB, branchId: branchB, kind: 'TRANSFER_DIFFERENCE' },
      })
    ).id;

    // Pharmacy P1b: a purchase order with one line, the link to the receipt line, and a counter.
    const poLineMedicine = sourceBatch.medicineId;
    const purchaseOrder = await prisma.pharmacyPurchaseOrder.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        supplierId: supplier.id,
        number: `ISO/PO/${stamp}`,
        financialYear: 2026,
        createdBy: sampleB.users,
        idempotencyKey: `iso-po-${stamp}-key`,
        requestHash: 'h'.repeat(64),
      },
    });
    sampleB.pharmacy_purchase_orders = purchaseOrder.id;
    const poLine = await prisma.pharmacyPurchaseOrderLine.create({
      data: {
        tenantId: tenantB,
        poId: purchaseOrder.id,
        lineNo: 1,
        medicineId: poLineMedicine,
        enteredUnit: 'PACK',
        enteredQuantity: 1,
        orderedUnits: 10,
      },
    });
    sampleB.pharmacy_purchase_order_lines = poLine.id;
    const receiptLine = await prisma.pharmacyGoodsReceiptLine.findFirstOrThrow({
      where: { tenantId: tenantB, medicineId: poLineMedicine },
    });
    await prisma.pharmacyPurchaseOrder.update({
      where: { tenantId_id: { tenantId: tenantB, id: purchaseOrder.id } },
      data: { status: 'SENT', sentBy: sampleB.users, sentAt: new Date() },
    });
    sampleB.pharmacy_po_receipt_lines = (
      await prisma.pharmacyPoReceiptLine.create({
        data: {
          tenantId: tenantB,
          poLineId: poLine.id,
          receiptLineId: receiptLine.id,
          quantityUnits: 1,
        },
      })
    ).id;
    sampleB.pharmacy_po_counters = (
      await prisma.pharmacyPoCounter.create({
        data: { tenantId: tenantB, financialYear: 2026, lastNumber: 1 },
      })
    ).id;
    // Pharmacy P4(b): a supplier return and a stock audit, each with one line.
    const supplierReturn = await prisma.pharmacySupplierReturn.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        supplierId: supplier.id,
        createdBy: sampleB.users,
        idempotencyKey: `iso-return-${stamp}-key`,
        requestHash: 'h'.repeat(64),
      },
    });
    sampleB.pharmacy_supplier_returns = supplierReturn.id;
    sampleB.pharmacy_supplier_return_lines = (
      await prisma.pharmacySupplierReturnLine.create({
        data: {
          tenantId: tenantB,
          returnId: supplierReturn.id,
          lineNo: 1,
          medicineId: sourceBatch.medicineId,
          batchId: sourceBatch.id,
          quantityUnits: 1,
          reason: 'Damaged',
        },
      })
    ).id;
    const stockAudit = await prisma.pharmacyStockAudit.create({
      data: { tenantId: tenantB, branchId: branchB, createdBy: sampleB.users },
    });
    sampleB.pharmacy_stock_audits = stockAudit.id;
    sampleB.pharmacy_stock_audit_lines = (
      await prisma.pharmacyStockAuditLine.create({
        data: {
          tenantId: tenantB,
          auditId: stockAudit.id,
          lineNo: 1,
          medicineId: sourceBatch.medicineId,
          batchId: sourceBatch.id,
          systemUnits: sourceBatch.quantityOnHand,
        },
      })
    ).id;
    // Pharmacy P8: a business profile with a licence and a number counter.
    const profileB = await prisma.pharmacyBusinessProfile.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        legalName: 'Iso pharmacy',
        addressLine1: 'Iso road',
      },
    });
    sampleB.pharmacy_business_profiles = profileB.id;
    sampleB.pharmacy_drug_licences = (
      await prisma.pharmacyDrugLicence.create({
        data: {
          tenantId: tenantB,
          profileId: profileB.id,
          label: 'Retail',
          number: `ISO-${stamp}`,
        },
      })
    ).id;
    sampleB.pharmacy_number_counters = (
      await prisma.pharmacyNumberCounter.create({
        data: {
          tenantId: tenantB,
          profileId: profileB.id,
          kind: 'BILL',
          financialYear: 2026,
          lastNumber: 1,
        },
      })
    ).id;
    // Pharmacy Part 10: a customer, a sale with a line and a payment (the ledger rows come from triggers), and an H1 register entry.
    sampleB.pharmacy_customers = (
      await prisma.pharmacyCustomer.create({
        data: { tenantId: tenantB, name: 'Iso customer', customerType: 'WALK_IN' },
      })
    ).id;
    await prisma.$transaction(async (tx) => {
      const sale = await tx.pharmacySale.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          profileId: profileB.id,
          saleNumber: `ISO-${stamp}`,
          financialYear: 2026,
          customerId: sampleB.pharmacy_customers!,
          mrpTotalPaise: 100,
          taxablePaise: 90,
          gstPaise: 10,
          totalPaise: 100,
          billedBy: sampleB.users!,
          idempotencyKey: `iso-sale-${stamp}-key`,
          requestHash: 'h',
        },
      });
      sampleB.pharmacy_sales = sale.id;
      const line = await tx.pharmacySaleLine.create({
        data: {
          tenantId: tenantB,
          saleId: sale.id,
          lineNo: 1,
          medicineId: sourceBatch.medicineId,
          medicineName: 'Iso medicine',
          schedule: 'H1',
          batchId: sourceBatch.id,
          batchNumber: sourceBatch.batchNumber,
          expiryDate: sourceBatch.expiryDate,
          unitLevel: 'LOOSE',
          quantityEntered: 1,
          quantityUnits: 1,
          unitsPerPack: 10,
          mrpPerPackPaise: 1000,
          listAmountPaise: 100,
          amountPaise: 100,
          gstRateBp: 1200,
          taxablePaise: 90,
          gstPaise: 10,
          lineTotalPaise: 100,
        },
      });
      sampleB.pharmacy_sale_lines = line.id;
      sampleB.pharmacy_sale_payments = (
        await tx.pharmacySalePayment.create({
          data: {
            tenantId: tenantB,
            saleId: sale.id,
            branchId: branchB,
            paymentModeId: sampleB.payment_modes!,
            amountPaise: 100,
            receivedBy: sampleB.users!,
          },
        })
      ).id;
      sampleB.pharmacy_schedule_register = (
        await tx.pharmacyScheduleRegisterEntry.create({
          data: {
            tenantId: tenantB,
            saleId: sale.id,
            saleLineId: line.id,
            branchId: branchB,
            medicineId: sourceBatch.medicineId,
            schedule: 'H1',
            quantityUnits: 1,
            patientName: 'Iso patient',
            patientAddress: 'Iso road',
            prescriberName: 'Dr Iso',
            prescriberRegNo: 'ISO-1',
            rxDate: new Date('2026-12-05T00:00:00Z'),
          },
        })
      ).id;
    });
    sampleB.pharmacy_ledger_entries = (
      await prisma.pharmacyLedgerEntry.findFirstOrThrow({
        where: { saleId: sampleB.pharmacy_sales! },
      })
    ).id;
    // Pharmacy Part 12: a dues receipt.
    sampleB.pharmacy_due_receipts = (
      await prisma.pharmacyDueReceipt.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          profileId: profileB.id,
          receiptNumber: `ISO-R-${stamp}`,
          financialYear: 2026,
          customerId: sampleB.pharmacy_customers!,
          totalPaise: 100,
          receivedBy: sampleB.users!,
          idempotencyKey: `iso-due-${stamp}-key`,
          requestHash: 'h',
        },
      })
    ).id;
    // Pharmacy Part 13: an offer with a target and one use.
    const offerB = await prisma.pharmacyOffer.create({
      data: {
        tenantId: tenantB,
        name: 'Iso offer',
        kind: 'PERCENT',
        value: 500,
        validFrom: new Date('2026-01-01T00:00:00Z'),
        validTo: new Date('2027-01-01T00:00:00Z'),
        createdBy: sampleB.users,
      },
    });
    sampleB.pharmacy_offers = offerB.id;
    sampleB.pharmacy_offer_targets = (
      await prisma.pharmacyOfferTarget.create({
        data: { tenantId: tenantB, offerId: offerB.id, category: 'Tablet' },
      })
    ).id;
    sampleB.pharmacy_offer_redemptions = (
      await prisma.pharmacyOfferRedemption.create({
        data: {
          tenantId: tenantB,
          offerId: offerB.id,
          saleId: sampleB.pharmacy_sales!,
          discountPaise: 5,
        },
      })
    ).id;
    // Pharmacy Part 14: a return of that sale with its line and its refund.
    await prisma.$transaction(async (tx) => {
      const ret = await tx.pharmacyReturn.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          saleId: sampleB.pharmacy_sales!,
          profileId: profileB.id,
          creditNoteNumber: `ISO-CN-${stamp}`,
          financialYear: 2026,
          reason: 'Iso return',
          totalPaise: 100,
          taxablePaise: 90,
          gstPaise: 10,
          refundPaise: 100,
          dueReductionPaise: 0,
          createdBy: sampleB.users,
          idempotencyKey: `iso-ret-${stamp}-key`,
          requestHash: 'h',
        },
      });
      sampleB.pharmacy_returns = ret.id;
      sampleB.pharmacy_return_lines = (
        await tx.pharmacyReturnLine.create({
          data: {
            tenantId: tenantB,
            returnId: ret.id,
            lineNo: 1,
            saleLineId: sampleB.pharmacy_sale_lines!,
            batchId: sourceBatch.id,
            unitLevel: 'LOOSE',
            quantityEntered: 1,
            quantityUnits: 1,
            amountPaise: 100,
            taxablePaise: 90,
            gstPaise: 10,
            disposition: 'RESTOCK',
          },
        })
      ).id;
      sampleB.pharmacy_return_refunds = (
        await tx.pharmacyReturnRefund.create({
          data: {
            tenantId: tenantB,
            returnId: ret.id,
            saleId: sampleB.pharmacy_sales!,
            branchId: branchB,
            paymentModeId: sampleB.payment_modes!,
            amountPaise: 100,
            paidBy: sampleB.users!,
          },
        })
      ).id;
    });
    // Pharmacy Part 15: a counter, a closed shift and its count.
    const counterB = await prisma.pharmacyCounter.create({
      data: { tenantId: tenantB, branchId: branchB, name: `Iso counter ${stamp}` },
    });
    sampleB.pharmacy_counters = counterB.id;
    const shiftB = await prisma.pharmacyShift.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        counterId: counterB.id,
        userId: sampleB.users!,
      },
    });
    sampleB.pharmacy_shifts = shiftB.id;
    sampleB.pharmacy_shift_counts = (
      await prisma.pharmacyShiftCount.create({
        data: {
          tenantId: tenantB,
          shiftId: shiftB.id,
          paymentModeId: sampleB.payment_modes!,
          expectedPaise: 0,
          countedPaise: 0,
          differencePaise: 0,
        },
      })
    ).id;
    // Step 6a: a test the doctor ordered (only possible while the visit is IN_CONSULTATION).
    const testItem = await prisma.chargeItem.create({
      data: {
        tenantId: tenantB,
        code: `ISO_TEST_${stamp}`,
        name: 'ISO test',
        kind: 'INVESTIGATION',
      },
    });
    const testOrder = await prisma.investigationOrder.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        visitId: money.visit.id,
        doctorProfileId: sampleB.doctor_profiles!,
        chargeItemId: testItem.id,
        codeSnapshot: testItem.code,
        nameSnapshot: testItem.name,
        orderedBy: doctorUserId,
      },
    });
    sampleB.investigation_orders = testOrder.id;
    await prisma.consultation.update({
      where: { id: note.id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
    await prisma.opdVisit.update({
      where: { id: money.visit.id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
    const addendum = await prisma.consultationAddendum.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        consultationId: note.id,
        visitId: money.visit.id,
        addendumText: 'ISO addendum',
        reason: 'ISO reason',
        addedBy: doctorUserId,
      },
    });
    sampleB.consultation_addenda = addendum.id;
    const ledgerRow = await prisma.ledgerEntry.findFirstOrThrow({ where: { tenantId: tenantB } });
    sampleB.ledger_entries = ledgerRow.id;

    // Step 6a: the test is billed (bill + line + receipt + payment), then a refund is asked for,
    // approved by ANOTHER user and written, all in one transaction (the database checks at commit).
    const approver = await prisma.user.create({
      data: {
        tenantId: tenantB,
        code: `ISO_APPROVER_${stamp}`,
        email: `iso_approver_${stamp}@example.test`,
        displayName: 'ISO approver',
        passwordHash: 'x',
      },
    });
    const refundSample = await prisma.$transaction(async (tx) => {
      const bill = await tx.bill.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          visitId: money.visit.id,
          billType: 'INVESTIGATION',
          billNumber: `ISO_IBILL_${stamp}`,
          subtotalPaise: 500,
          totalPaise: 500,
          idempotencyKey: `ISO_IBILL_KEY_${stamp}`,
          createdBy: sampleB.users,
        },
      });
      const line = await tx.billLine.create({
        data: {
          tenantId: tenantB,
          billId: bill.id,
          lineNo: 1,
          kind: 'INVESTIGATION',
          chargeItemId: testItem.id,
          codeSnapshot: testItem.code,
          descriptionSnapshot: testItem.name,
          unitPricePaise: 500,
          lineTotalPaise: 500,
        },
      });
      await tx.investigationOrder.update({
        where: { id: testOrder.id },
        data: {
          status: 'BILLED',
          billLineId: line.id,
          resolvedBy: sampleB.users,
          resolvedAt: new Date(),
        },
      });
      const receipt = await tx.receipt.create({
        data: {
          tenantId: tenantB,
          billId: bill.id,
          branchId: branchB,
          receiptNumber: `ISO_IRCPT_${stamp}`,
          totalPaise: 500,
          issuedBy: sampleB.users,
          idempotencyKey: `ISO_IRCPT_KEY_${stamp}`,
        },
      });
      const payment = await tx.payment.create({
        data: {
          tenantId: tenantB,
          billId: bill.id,
          branchId: branchB,
          receiptId: receipt.id,
          paymentModeId: sampleB.payment_modes!,
          amountPaise: 500,
          receivedBy: sampleB.users,
          idempotencyKey: `ISO_IPAY_KEY_${stamp}`,
        },
      });
      const request = await tx.refundRequest.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          billId: bill.id,
          visitId: money.visit.id,
          requestType: 'REFUND',
          amountPaise: 200,
          reason: 'ISO refund',
          requestedBy: sampleB.users,
          idempotencyKey: `ISO_RF_KEY_${stamp}`,
        },
      });
      await tx.refundRequest.update({
        where: { id: request.id },
        data: {
          status: 'APPROVED',
          decidedBy: approver.id,
          decidedAt: new Date(),
          refundNumber: `ISO_RF_${stamp}`,
        },
      });
      const refund = await tx.refund.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          billId: bill.id,
          requestId: request.id,
          paymentId: payment.id,
          paymentModeId: sampleB.payment_modes!,
          amountPaise: 200,
          refundedBy: approver.id,
        },
      });
      return { request, refund, bill, line };
    });
    sampleB.refund_requests = refundSample.request.id;
    sampleB.refunds = refundSample.refund.id;

    // Radiology R3: the work item of the scan on that bill (made after the refund rows: a done scan blocks later refunds).
    sampleB.radiology_studies = (
      await prisma.radiologyStudy.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          visitId: money.visit.id,
          patientId: sampleB.patients!,
          orderId: testOrder.id,
          billId: refundSample.bill.id,
          billLineId: refundSample.line.id,
          chargeItemId: testItem.id,
          codeSnapshot: testItem.code,
          nameSnapshot: testItem.name,
          modality: 'XRAY',
          status: 'DONE',
          technicianId: sampleB.users!,
          doneAt: new Date(),
        },
      })
    ).id;
    // Radiology R4: a contrast consent and a usage line (with its stock move) for that scan.
    sampleB.radiology_contrast_consents = (
      await prisma.radiologyContrastConsent.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          studyId: sampleB.radiology_studies!,
          recordedBy: sampleB.users!,
        },
      })
    ).id;
    const usageMove = await prisma.radiologyConsumableMove.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        consumableId: sampleB.radiology_consumables!,
        moveType: 'USAGE',
        delta: -1,
        balanceAfter: 2,
        studyId: sampleB.radiology_studies!,
        createdBy: sampleB.users!,
      },
    });
    sampleB.radiology_study_usage = (
      await prisma.radiologyStudyUsage.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          studyId: sampleB.radiology_studies!,
          consumableId: sampleB.radiology_consumables!,
          moveId: usageMove.id,
          quantity: 1,
          recordedBy: sampleB.users!,
        },
      })
    ).id;
    // Radiology R5: one report version and one opening of it (the scan row was written as done: its bill already has a refund).
    const reportRow = await prisma.radiologyReport.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        studyId: sampleB.radiology_studies!,
        version: 1,
        format: 'PDF',
        storageKey: `radiology/reports/iso-${stamp}.pdf`,
        contentType: 'application/pdf',
        originalFilename: 'iso.pdf',
        sizeBytes: 10,
        sha256: 'a'.repeat(64),
        uploadedBy: sampleB.users!,
      },
    });
    sampleB.radiology_reports = reportRow.id;
    await prisma.radiologyStudy.update({
      where: { id: sampleB.radiology_studies! },
      data: { status: 'REPORTED', reportedAt: new Date() },
    });
    sampleB.radiology_report_views = (
      await prisma.radiologyReportView.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          reportId: reportRow.id,
          studyId: sampleB.radiology_studies!,
          viewedBy: sampleB.users!,
          viewKind: 'VIEW',
        },
      })
    ).id;
    // Radiology R6: one record of sending the report to the patient (no number, no text).
    sampleB.radiology_report_shares = (
      await prisma.radiologyReportShare.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          reportId: reportRow.id,
          studyId: sampleB.radiology_studies!,
          channel: 'WHATSAPP',
          status: 'SENT',
          sentBy: sampleB.users!,
        },
      })
    ).id;

    // Radiology fixes (b): the hospital's Radiology settings and the doctor's "new scan report" notice.
    sampleB.radiology_settings = (
      await prisma.radiologySetting.create({
        data: { tenantId: tenantB, autoSend: true, updatedBy: sampleB.users! },
      })
    ).id;
    // Radiology fixes (c): the hospital's own messaging sender (credentials are stored sealed).
    sampleB.hospital_message_senders = (
      await prisma.hospitalMessageSender.create({
        data: {
          tenantId: tenantB,
          channel: 'WHATSAPP',
          senderNumber: '+918041230002',
          credentialsSealed: 'v1:aXY=:dGFn:Ym9keQ==',
          enabled: true,
          changedBy: 'indigo',
        },
      })
    ).id;
    // Batch 3: a profile photo of a hospital user.
    sampleB.user_photos = (
      await prisma.userPhoto.create({
        data: {
          tenantId: tenantB,
          userId: sampleB.users!,
          storageKey: 'user-photos/sample',
          contentType: 'image/png',
          byteSize: 10,
          sha256: 'a'.repeat(64),
        },
      })
    ).id;
    // Radiology batch 2: a scan raised at the reception without a consultation (a SCAN_ORDER visit, no doctor: a walk-in).
    const scanOrderVisit = await prisma.opdVisit.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        patientId: sampleB.patients!,
        doctorProfileId: null,
        visitType: 'SCAN_ORDER',
        visitDate: new Date(),
        status: 'COMPLETED',
        completedAt: new Date(),
        createdBy: sampleB.users!,
      },
    });
    sampleB.radiology_reception_orders = (
      await prisma.radiologyReceptionOrder.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          visitId: scanOrderVisit.id,
          walkIn: true,
          emergency: true,
          idempotencyKey: 'rls-sample-reception-order',
          createdBy: sampleB.users!,
        },
      })
    ).id;
    sampleB.radiology_report_notices = (
      await prisma.radiologyReportNotice.create({
        data: {
          tenantId: tenantB,
          branchId: branchB,
          reportId: reportRow.id,
          studyId: sampleB.radiology_studies!,
          doctorProfileId: sampleB.doctor_profiles!,
        },
      })
    ).id;

    // Step 7-3: a print template of hospital B (the app role may change only its setting columns).
    const printTemplate = await prisma.printTemplate.create({
      data: {
        tenantId: tenantB,
        docType: 'RECEIPT',
        paper: 'A5',
        createdBy: sampleB.users,
        updatedBy: sampleB.users,
      },
    });
    sampleB.print_templates = printTemplate.id;

    // Step 8c: an extra print value of hospital B (never deleted, only its text columns change).
    const printValue = await prisma.printValue.create({
      data: {
        tenantId: tenantB,
        key: 'iso_value',
        label: 'Iso',
        value: 'iso',
        createdBy: sampleB.users,
        updatedBy: sampleB.users,
      },
    });
    sampleB.print_values = printValue.id;

    // Step 7d: the staff code settings of hospital B (one row per hospital, the hospital id is the key).
    await prisma.staffCodeSettings.create({ data: { tenantId: tenantB } });
    sampleB.staff_code_settings = tenantB;

    // Step 7e: a stored picture (the signature of the sample doctor of hospital B).
    const storedImage = await prisma.storedImage.create({
      data: {
        tenantId: tenantB,
        purpose: 'DOCTOR_SIGNATURE',
        doctorProfileId: sampleB.doctor_profiles!,
        contentType: 'image/png',
        byteSize: 10,
        width: 20,
        height: 20,
        sha256: 'd'.repeat(64),
        storageKey: 'images/rls-sample',
        createdBy: sampleB.users,
      },
    });
    sampleB.stored_images = storedImage.id;

    // Step 2.1b: a version of the sample note, a view log row and an Indigo access row.
    const version = await prisma.consultationVersion.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        consultationId: sampleB.consultations!,
        visitId: sampleB.opd_visits!,
        versionNo: 1,
        reason: 'sample reason',
        snapshot: {},
        editedBy: sampleB.users,
      },
    });
    sampleB.consultation_versions = version.id;
    const viewed = await prisma.patientViewLog.create({
      data: {
        tenantId: tenantB,
        branchId: branchB,
        viewerUserId: sampleB.users,
        patientId: sampleB.patients!,
      },
    });
    sampleB.patient_view_log = viewed.id;
    const entered = await prisma.indigoAccessLog.create({
      data: { tenantId: tenantB, hqUserId: 'sample-hq', userId: sampleB.users, action: 'ENTER' },
    });
    sampleB.indigo_access_log = entered.id;
    const term = await prisma.terminologyOverride.create({
      data: { tenantId: tenantB, key: 'patient', text: 'Client' },
    });
    sampleB.terminology_overrides = term.id;
    const libTemplate = await prisma.printLibraryTemplate.create({
      data: {
        docType: 'RECEIPT',
        key: `iso-${Date.now()}`,
        name: `Isolation ${Date.now()}`,
        input: {},
      },
    });
    const assigned = await prisma.printLibraryAssignment.create({
      data: { tenantId: tenantB, templateId: libTemplate.id },
    });
    sampleB.print_library_assignments = assigned.id;

    const inpatient = { tenantId: tenantB, branchId: branchB };
    const roomCategory = await prisma.ipdRoomCategory.create({
      data: { ...inpatient, name: 'General' },
    });
    sampleB.ipd_room_categories = roomCategory.id;
    const roomRate = await prisma.ipdRoomRate.create({
      data: {
        ...inpatient,
        categoryId: roomCategory.id,
        ratePaise: 100000,
        effectiveFrom: new Date('2026-12-01T00:00:00.000Z'),
        createdBy: sampleB.users!,
      },
    });
    sampleB.ipd_room_rates = roomRate.id;
    const ward = await prisma.ipdWard.create({
      data: { ...inpatient, categoryId: roomCategory.id, name: 'First floor' },
    });
    sampleB.ipd_wards = ward.id;
    const bed = await prisma.ipdBed.create({ data: { ...inpatient, wardId: ward.id, bedNo: 1 } });
    sampleB.ipd_beds = bed.id;
    const inpatientSettings = await prisma.ipdSettings.create({ data: inpatient });
    sampleB.ipd_settings = inpatientSettings.id;
    const admission = await prisma.ipdAdmission.create({
      data: {
        ...inpatient,
        patientId: sampleB.patients!,
        ipNumber: `2026/${stamp}`,
        source: 'ROUTINE',
        consultantId: sampleB.doctor_profiles!,
        reason: 'isolation',
        admittedAt: new Date(),
        idempotencyKey: `iso-${stamp}`,
        createdBy: sampleB.users!,
      },
    });
    sampleB.ipd_admissions = admission.id;
    const bedAssignment = await prisma.ipdBedAssignment.create({
      data: {
        ...inpatient,
        admissionId: admission.id,
        bedId: bed.id,
        categoryId: roomCategory.id,
        fromAt: new Date(),
        createdBy: sampleB.users!,
      },
    });
    sampleB.ipd_bed_assignments = bedAssignment.id;
    const admissionChange = await prisma.ipdAdmissionChange.create({
      data: {
        ...inpatient,
        admissionId: admission.id,
        changes: [{ field: 'reason', old: 'isolation', new: 'isolation again' }],
        changedBy: sampleB.users!,
        changedAt: new Date(),
      },
    });
    sampleB.ipd_admission_changes = admissionChange.id;
    const cancelRequest = await prisma.ipdCancelRequest.create({
      data: {
        ...inpatient,
        admissionId: admission.id,
        reason: 'isolation',
        requestedBy: sampleB.users!,
        requestedAt: new Date(),
        idempotencyKey: `iso-cancel-${stamp}`,
      },
    });
    sampleB.ipd_cancel_requests = cancelRequest.id;
    // an inpatient order is written with its visit and test row, together (the database checks at commit)
    sampleB.ipd_orders = await prisma.$transaction(async (tx) => {
      const test = await tx.chargeItem.create({
        data: {
          tenantId: tenantB,
          code: `ISO-ORD-${stamp}`,
          name: 'Isolation blood count',
          kind: 'INVESTIGATION',
        },
      });
      const visit = await tx.opdVisit.create({
        data: {
          ...inpatient,
          patientId: sampleB.patients!,
          doctorProfileId: sampleB.doctor_profiles!,
          visitType: 'SCAN_ORDER',
          visitDate: new Date(),
          status: 'COMPLETED',
          completedAt: new Date(),
          createdBy: sampleB.users!,
        },
      });
      const row = await tx.investigationOrder.create({
        data: {
          ...inpatient,
          visitId: visit.id,
          doctorProfileId: sampleB.doctor_profiles!,
          chargeItemId: test.id,
          codeSnapshot: test.code,
          nameSnapshot: test.name,
          status: 'ON_ADMISSION',
          orderedBy: sampleB.users!,
        },
      });
      const order = await tx.ipdOrder.create({
        data: {
          ...inpatient,
          admissionId: admission.id,
          visitId: visit.id,
          orderId: row.id,
          chargeItemId: test.id,
          doctorId: sampleB.doctor_profiles!,
          pricePaise: 0,
          orderedBy: sampleB.users!,
          createdAt: new Date(),
          idempotencyKey: `iso-order-${stamp}`,
        },
      });
      return order.id;
    });
    const feeRate = await prisma.ipdDailyFeeRate.create({
      data: {
        ...inpatient,
        nursingPaise: 1,
        dutyDoctorPaise: 1,
        effectiveFrom: new Date('2026-01-01'),
      },
    });
    sampleB.ipd_daily_fee_rates = feeRate.id;
    const ipdCharge = await prisma.ipdCharge.create({
      data: {
        ...inpatient,
        admissionId: admission.id,
        entryType: 'CHARGE',
        kind: 'NURSING',
        source: 'DAILY',
        chargeDate: new Date('2026-01-01'),
        quantity: 1,
        unitPricePaise: 1,
        amountPaise: 1,
        descriptionSnapshot: '',
        createdBy: sampleB.users!,
        createdAt: new Date(),
      },
    });
    sampleB.ipd_charges = ipdCharge.id;
    const ipdDiscount = await prisma.ipdDiscount.create({
      data: {
        ...inpatient,
        admissionId: admission.id,
        entryType: 'DISCOUNT',
        amountPaise: 1,
        reason: 'isolation',
        idempotencyKey: `iso-discount-${stamp}`,
        approvedBy: sampleB.users!,
        createdAt: new Date(),
      },
    });
    sampleB.ipd_discounts = ipdDiscount.id;
    const visitFee = await prisma.ipdDoctorVisitFee.create({
      data: {
        ...inpatient,
        doctorProfileId: sampleB.doctor_profiles!,
        feePaise: 1,
        effectiveFrom: new Date('2026-01-01'),
        createdBy: sampleB.users!,
      },
    });
    sampleB.ipd_doctor_visit_fees = visitFee.id;
    const tallyEntry = await prisma.ipdTallyEntry.create({
      data: {
        ...inpatient,
        admissionId: admission.id,
        tallyDate: new Date('2026-01-01'),
        kind: 'VISIT',
        doctorProfileId: sampleB.doctor_profiles!,
        quantity: 1,
        idempotencyKey: `iso-tally-${stamp}`,
        createdBy: sampleB.users!,
      },
    });
    sampleB.ipd_tally_entries = tallyEntry.id;
    // only the doctor of an entry signs it
    const signer = await prisma.doctorProfile.findUniqueOrThrow({
      where: { id: sampleB.doctor_profiles! },
    });
    // a signature commits only together with its charge
    const [signature] = await prisma.$transaction([
      prisma.ipdTallySignature.create({
        data: {
          ...inpatient,
          admissionId: admission.id,
          tallyEntryId: tallyEntry.id,
          signedBy: signer.userId,
        },
      }),
      prisma.ipdCharge.create({
        data: {
          ...inpatient,
          admissionId: admission.id,
          entryType: 'CHARGE',
          kind: 'CONSULTANT_VISIT',
          source: 'TALLY',
          chargeDate: new Date('2026-01-01'),
          quantity: 1,
          unitPricePaise: 1,
          amountPaise: 1,
          descriptionSnapshot: '',
          tallyEntryId: tallyEntry.id,
          idempotencyKey: `iso-tally-charge-${stamp}`,
          createdBy: sampleB.users!,
          createdAt: new Date(),
        },
      }),
    ]);
    sampleB.ipd_tally_signatures = signature.id;
    const outside = await prisma.ipdVisitingDoctor.create({
      data: {
        tenantId: inpatient.tenantId,
        name: 'isolation',
        phone: '9000000001',
        createdBy: sampleB.users!,
      },
    });
    sampleB.ipd_visiting_doctors = outside.id;
    const link = await prisma.ipdVisitingLogin.create({
      data: {
        tenantId: inpatient.tenantId,
        visitingDoctorId: outside.id,
        userId: sampleB.users!,
        createdBy: sampleB.users!,
      },
    });
    sampleB.ipd_visiting_logins = link.id;
    const visit = await prisma.ipdTallyEntry.create({
      data: {
        ...inpatient,
        admissionId: admission.id,
        tallyDate: new Date('2026-01-01'),
        kind: 'VISIT',
        visitingDoctorId: outside.id,
        quantity: 1,
        idempotencyKey: `iso-visiting-${stamp}`,
        createdBy: sampleB.users!,
      },
    });
    const change = await prisma.ipdVisitFeeOverride.create({
      data: {
        ...inpatient,
        admissionId: admission.id,
        tallyEntryId: visit.id,
        number: 1,
        previousPricePaise: 0,
        pricePaise: 1,
        reason: 'isolation',
        idempotencyKey: `iso-fee-${stamp}`,
        createdBy: sampleB.users!,
        createdAt: new Date(),
      },
    });
    sampleB.ipd_visit_fee_overrides = change.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('every tenant table has FORCE RLS and app policies cover USING + WITH CHECK on app.tenant_id', async () => {
    const client = createPgClient('owner');
    await client.connect();
    try {
      const tables = await listTenantTables(client);
      expect(tables.length).toBeGreaterThan(0);

      for (const table of tables) {
        const force = await client.query<{ ok: boolean }>(
          `
          SELECT (c.relrowsecurity AND c.relforcerowsecurity) AS ok
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = $1
          `,
          [table],
        );
        expect(force.rows[0]?.ok).toBe(true);

        const policies = await client.query<{
          policyname: string;
          cmd: string;
          qual: string | null;
          with_check: string | null;
          roles: string[];
        }>(
          `
          SELECT policyname, cmd, qual, with_check, roles
          FROM pg_policies
          WHERE schemaname = 'public' AND tablename = $1
          `,
          [table],
        );

        const appPolicies = policies.rows.filter(
          (p) => p.roles.includes('hospigo_app') || p.roles.includes('public'),
        );
        expect(appPolicies.length).toBeGreaterThan(0);

        const hasUsing = appPolicies.some(
          (p) => typeof p.qual === 'string' && p.qual.includes('app.tenant_id'),
        );
        const hasCheck = appPolicies.some(
          (p) => typeof p.with_check === 'string' && p.with_check.includes('app.tenant_id'),
        );
        expect({ table, hasUsing, hasCheck }).toEqual({ table, hasUsing: true, hasCheck: true });
      }
    } finally {
      await client.end();
    }
  });

  it('tenant A select sees zero tenant-B rows; unset tenant sees zero', async () => {
    const client = createPgClient('app');
    await client.connect();
    try {
      const owner = createPgClient('owner');
      await owner.connect();
      const tables = await listTenantTables(owner);
      await owner.end();

      for (const table of tables) {
        expect(sampleB[table]).toBeDefined();

        const hasTenantId = await tableHasColumn(client, table, 'tenant_id');
        const hasId = await tableHasColumn(client, table, 'id');
        const bFilter = hasTenantId
          ? `tenant_id = '${tenantB.replace(/'/g, "''")}'`
          : `id = '${tenantB.replace(/'/g, "''")}'`;
        const selectList = hasId ? 'id' : 'tenant_id';

        const asA = await withTenant(client, tenantA, async () => {
          const r = await client.query(
            `SELECT ${selectList} FROM ${quoteIdent(table)} WHERE ${bFilter}`,
          );
          return r.rowCount ?? 0;
        });
        expect({ table, asA }).toEqual({ table, asA: 0 });

        const unset = await withTenant(client, null, async () => {
          const r = await client.query(`SELECT ${selectList} FROM ${quoteIdent(table)}`);
          return r.rowCount ?? 0;
        });
        expect({ table, unset }).toEqual({ table, unset: 0 });
      }
    } finally {
      await client.end();
    }
  });

  it('tenant A update/delete of tenant-B rows affects 0 rows (or is denied)', async () => {
    const client = createPgClient('app');
    await client.connect();
    try {
      const owner = createPgClient('owner');
      await owner.connect();
      const tables = await listTenantTables(owner);
      await owner.end();

      for (const table of tables) {
        const sampleId = sampleB[table];
        expect(sampleId).toBeDefined();
        const hasId = await tableHasColumn(client, table, 'id');

        const canUpdate = await client.query<{ ok: boolean }>(
          `SELECT has_table_privilege('hospigo_app', $1, 'UPDATE') AS ok`,
          [`public.${table}`],
        );
        const canDelete = await client.query<{ ok: boolean }>(
          `SELECT has_table_privilege('hospigo_app', $1, 'DELETE') AS ok`,
          [`public.${table}`],
        );

        await withTenant(client, tenantA, async () => {
          if (canUpdate.rows[0]?.ok) {
            let upd;
            if (!hasId) {
              upd = await client.query(
                `UPDATE ${quoteIdent(table)} SET tenant_id = tenant_id
                 WHERE tenant_id = $1 RETURNING tenant_id`,
                [tenantB],
              );
            } else {
              const hasIsActive = await tableHasColumn(client, table, 'is_active');
              upd = hasIsActive
                ? await client.query(
                    `UPDATE ${quoteIdent(table)} SET is_active = is_active WHERE id = $1 RETURNING id`,
                    [sampleId],
                  )
                : await client.query(
                    `UPDATE ${quoteIdent(table)} SET tenant_id = tenant_id WHERE id = $1 RETURNING id`,
                    [sampleId],
                  );
            }
            expect({ table, updated: upd.rowCount }).toEqual({ table, updated: 0 });
          } else {
            // A refused statement aborts the transaction; the savepoint lets the DELETE probe
            // below run too (prescription_items can be deleted but never updated).
            await client.query('SAVEPOINT update_probe');
            await expect(
              hasId
                ? client.query(`UPDATE ${quoteIdent(table)} SET id = id WHERE id = $1`, [sampleId])
                : client.query(
                    `UPDATE ${quoteIdent(table)} SET tenant_id = tenant_id WHERE tenant_id = $1`,
                    [tenantB],
                  ),
            ).rejects.toThrow();
            await client.query('ROLLBACK TO SAVEPOINT update_probe');
          }

          if (canDelete.rows[0]?.ok) {
            const del = hasId
              ? await client.query(`DELETE FROM ${quoteIdent(table)} WHERE id = $1 RETURNING id`, [
                  sampleId,
                ])
              : await client.query(
                  `DELETE FROM ${quoteIdent(table)} WHERE tenant_id = $1 RETURNING tenant_id`,
                  [tenantB],
                );
            expect({ table, deleted: del.rowCount }).toEqual({ table, deleted: 0 });
          } else {
            await expect(
              hasId
                ? client.query(`DELETE FROM ${quoteIdent(table)} WHERE id = $1`, [sampleId])
                : client.query(`DELETE FROM ${quoteIdent(table)} WHERE tenant_id = $1`, [tenantB]),
            ).rejects.toThrow();
          }
        });
      }
    } finally {
      await client.end();
    }
  });

  it('INSERT with foreign tenant_id while context is A is refused for key tables', async () => {
    const stamp = Date.now();
    for (const table of INSERT_REFUSAL_TABLES) {
      // Fresh connection per probe: a failed statement aborts the PG transaction.
      const client = createPgClient('app');
      await client.connect();
      try {
        await client.query('BEGIN');
        await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantA]);
        const sql = insertSqlForForeignTenant(table, {
          tenantB,
          branchB,
          moduleIdForBranchInsert,
          moduleIdForSubInsert,
          stamp,
          roleId: sampleB.roles,
          userId: sampleB.users,
        });
        await expect(client.query(sql.text, sql.values)).rejects.toThrow(
          /row-level security|policy/i,
        );
        await client.query('ROLLBACK');
      } finally {
        await client.end();
      }
    }
    void branchA;
    void moduleId;
    void permissionId;
  });

  it('hq_create_first_superadmin succeeds once, refuses duplicate/unknown/inactive, writes hospital-scope SuperAdmin + audit', async () => {
    const hq = createPgClient('hq');
    await hq.connect();
    try {
      const code = `SA_${Date.now()}`;
      const email = `sa_${Date.now()}@example.test`;
      const first = await hq.query<{ hq_create_first_superadmin: string }>(
        `SELECT hq_create_first_superadmin($1, $2, $3, $4, $5)`,
        [superHospitalId, code, email, 'First Super', 'test-hash-not-a-secret'],
      );
      const userId = first.rows[0]!.hq_create_first_superadmin;
      expect(userId).toBeTruthy();

      const owner = createPgClient('owner');
      await owner.connect();
      try {
        const user = await owner.query<{ tenant_id: string; email: string }>(
          `SELECT tenant_id, email FROM users WHERE id = $1`,
          [userId],
        );
        expect(user.rows[0]?.tenant_id).toBe(superHospitalId);
        expect(user.rows[0]?.email).toBe(email.toLowerCase());

        const assignment = await owner.query<{ scope_type: string; role_code: string }>(
          `
          SELECT ra.scope_type::text AS scope_type, r.code AS role_code
          FROM role_assignments ra
          JOIN roles r ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id
          WHERE ra.tenant_id = $1 AND ra.user_id = $2 AND ra.is_active = true
          `,
          [superHospitalId, userId],
        );
        expect(assignment.rows).toHaveLength(1);
        expect(assignment.rows[0]?.scope_type).toBe('HOSPITAL');
        expect(assignment.rows[0]?.role_code).toBe('SUPER_ADMIN');

        const audit = await owner.query(
          `
          SELECT 1 FROM audit_logs
          WHERE tenant_id = $1
            AND action = 'CREATE_FIRST_SUPERADMIN'
            AND entity_type = 'users'
            AND entity_id = $2
          `,
          [superHospitalId, userId],
        );
        expect(audit.rowCount).toBe(1);
      } finally {
        await owner.end();
      }

      await expect(
        hq.query(`SELECT hq_create_first_superadmin($1, $2, $3, $4, $5)`, [
          superHospitalId,
          `${code}_2`,
          `other_${email}`,
          'Second Super',
          'test-hash-not-a-secret',
        ]),
      ).rejects.toThrow(/already has a SuperAdmin/i);

      await expect(
        hq.query(`SELECT hq_create_first_superadmin($1, $2, $3, $4, $5)`, [
          newId(),
          `UNK_${Date.now()}`,
          `unk_${Date.now()}@example.test`,
          'Unknown',
          'test-hash-not-a-secret',
        ]),
      ).rejects.toThrow();

      await expect(
        hq.query(`SELECT hq_create_first_superadmin($1, $2, $3, $4, $5)`, [
          inactiveHospitalId,
          `IN_${Date.now()}`,
          `in_${Date.now()}@example.test`,
          'Inactive Super',
          'test-hash-not-a-secret',
        ]),
      ).rejects.toThrow();
    } finally {
      await hq.end();
    }
  });

  it('hq_create_first_superadmin refuses inactive hospital', async () => {
    const hq = createPgClient('hq');
    await hq.connect();
    try {
      await expect(
        hq.query(`SELECT hq_create_first_superadmin($1, $2, $3, $4, $5)`, [
          inactiveHospitalId,
          `IN2_${Date.now()}`,
          `in2_${Date.now()}@example.test`,
          'Inactive Super 2',
          'test-hash-not-a-secret',
        ]),
      ).rejects.toThrow(/not active/i);
    } finally {
      await hq.end();
    }
  });

  it('hq_create_first_superadmin refuses SUSPENDED hospital', async () => {
    const hq = createPgClient('hq');
    await hq.connect();
    try {
      await expect(
        hq.query(`SELECT hq_create_first_superadmin($1, $2, $3, $4, $5)`, [
          suspendedHospitalId,
          `SU_${Date.now()}`,
          `su_${Date.now()}@example.test`,
          'Suspended Super',
          'test-hash-not-a-secret',
        ]),
      ).rejects.toThrow(/not active/i);
    } finally {
      await hq.end();
    }
  });

  it('concurrent hq_create_first_superadmin calls yield exactly one SuperAdmin', async () => {
    const stamp = Date.now();
    const call = async (n: number) => {
      const hq = createPgClient('hq');
      await hq.connect();
      try {
        return await hq.query<{ hq_create_first_superadmin: string }>(
          `SELECT hq_create_first_superadmin($1, $2, $3, $4, $5)`,
          [
            raceHospitalId,
            `RC_${stamp}_${n}`,
            `rc_${stamp}_${n}@example.test`,
            `Race Super ${n}`,
            'test-hash-not-a-secret',
          ],
        );
      } finally {
        await hq.end();
      }
    };

    const results = await Promise.allSettled([call(1), call(2)]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeTruthy();

    const owner = createPgClient('owner');
    await owner.connect();
    try {
      const admins = await owner.query(
        `
        SELECT ra.id
        FROM role_assignments ra
        JOIN roles r ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id
        WHERE ra.tenant_id = $1
          AND r.code = 'SUPER_ADMIN'
          AND ra.is_active = true
        `,
        [raceHospitalId],
      );
      expect(admins.rowCount).toBe(1);
    } finally {
      await owner.end();
    }
  });

  it('hospigo_hq privileges match explicit allowlist for every public table', async () => {
    const client = createPgClient('owner');
    await client.connect();
    try {
      const tables = await client.query<{ relname: string }>(`
        SELECT c.relname
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'
        ORDER BY 1
      `);

      for (const { relname } of tables.rows) {
        const allowed = HQ_ALLOWED[relname] ?? {
          select: false,
          insert: false,
          update: false,
          delete: false,
        };
        const actual = await client.query<Priv>(
          `
          SELECT
            has_table_privilege('hospigo_hq', $1, 'SELECT') AS select,
            has_table_privilege('hospigo_hq', $1, 'INSERT') AS insert,
            has_table_privilege('hospigo_hq', $1, 'UPDATE') AS update,
            has_table_privilege('hospigo_hq', $1, 'DELETE') AS delete
          `,
          [`public.${relname}`],
        );
        expect({ table: relname, priv: actual.rows[0] }).toEqual({
          table: relname,
          priv: allowed,
        });
      }
    } finally {
      await client.end();
    }
  });
});

function quoteIdent(ident: string): string {
  if (!/^[a-z_][a-z0-9_]*$/i.test(ident)) {
    throw new Error(`Refusing unsafe identifier: ${ident}`);
  }
  return `"${ident}"`;
}

function insertSqlForForeignTenant(
  table: (typeof INSERT_REFUSAL_TABLES)[number],
  ctx: {
    tenantB: string;
    branchB: string;
    moduleIdForBranchInsert: string;
    moduleIdForSubInsert: string;
    stamp: number;
    roleId: string;
    userId: string;
  },
): { text: string; values: unknown[] } {
  const id = newId();
  switch (table) {
    case 'branches':
      return {
        text: `INSERT INTO branches (id, tenant_id, code, name, access_code, is_main, is_active, created_at, updated_at)
               VALUES ($1, $2, $3, 'X', $4, false, true, NOW(), NOW())`,
        values: [id, ctx.tenantB, `X_${ctx.stamp}`, `xcode_${ctx.stamp}`],
      };
    case 'users':
      return {
        text: `INSERT INTO users (id, tenant_id, code, email, display_name, password_hash, is_active, created_at, updated_at)
               VALUES ($1, $2, $3, $4, 'X', 'h', true, NOW(), NOW())`,
        values: [id, ctx.tenantB, `XU_${ctx.stamp}`, `xu_${ctx.stamp}@example.test`],
      };
    case 'roles':
      return {
        text: `INSERT INTO roles (id, tenant_id, code, name, is_system, is_active, created_at, updated_at)
               VALUES ($1, $2, $3, 'X', false, true, NOW(), NOW())`,
        values: [id, ctx.tenantB, `XR_${ctx.stamp}`],
      };
    case 'role_assignments':
      return {
        text: `INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_type, is_active, created_at, updated_at)
               VALUES ($1, $2, $3, $4, 'HOSPITAL', true, NOW(), NOW())`,
        values: [id, ctx.tenantB, ctx.userId, ctx.roleId],
      };
    case 'user_branches':
      return {
        text: `INSERT INTO user_branches (id, tenant_id, user_id, branch_id, is_active, created_at, updated_at)
               VALUES ($1, $2, $3, $4, true, NOW(), NOW())`,
        values: [id, ctx.tenantB, ctx.userId, ctx.branchB],
      };
    case 'hospital_module_subscriptions':
      return {
        text: `INSERT INTO hospital_module_subscriptions (id, tenant_id, module_id, is_active, created_at, updated_at)
               VALUES ($1, $2, $3, true, NOW(), NOW())`,
        values: [id, ctx.tenantB, ctx.moduleIdForSubInsert],
      };
    case 'branch_modules':
      return {
        text: `INSERT INTO branch_modules (id, tenant_id, branch_id, module_id, enabled_by_indigo, restricted_by_hospital, is_active, created_at, updated_at)
               VALUES ($1, $2, $3, $4, true, false, true, NOW(), NOW())`,
        values: [id, ctx.tenantB, ctx.branchB, ctx.moduleIdForBranchInsert],
      };
    case 'audit_logs':
      return {
        text: `INSERT INTO audit_logs (id, tenant_id, action, entity_type, created_at)
               VALUES ($1, $2, 'X', 'x', NOW())`,
        values: [id, ctx.tenantB],
      };
    case 'hospital_settings':
      return {
        text: `INSERT INTO hospital_settings (id, tenant_id, key, value, effective_from, is_active, created_at, updated_at)
               VALUES ($1, $2, $3, '{}'::jsonb, NOW(), true, NOW(), NOW())`,
        values: [id, ctx.tenantB, `x_${ctx.stamp}`],
      };
    default: {
      const _exhaustive: never = table;
      throw new Error(`unhandled insert table: ${_exhaustive}`);
    }
  }
}
