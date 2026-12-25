import type { ChargeItemKind } from '../../generated/prisma';
import type { PriceItemRule } from '../opd-prices/opd-prices.config';

/** IPD: fixed codes and limits in one place. */
export const IPD_MODULE = 'IPD';

export const IPD_PERMISSIONS = {
  boardRead: 'ipd.board.read',
  admissionsRead: 'ipd.admissions.read',
  admissionsCreate: 'ipd.admissions.create',
  bedsAllot: 'ipd.beds.allot',
  setupWrite: 'ipd.setup.write',
  chargesRead: 'ipd.charges.read',
  chargesWrite: 'ipd.charges.write',
  discountsApprove: 'ipd.discounts.approve',
  depositsCollect: 'ipd.deposits.collect',
  refundsRequest: 'ipd.refunds.request',
  refundsApprove: 'ipd.refunds.approve',
  tallyWrite: 'ipd.tally.write',
  tallySign: 'ipd.tally.sign',
  ordersRaise: 'ipd.orders.raise',
  sheetsRead: 'ipd.sheets.read',
  insuranceManage: 'ipd.insurance.manage',
  /** Held by the Super Admin only; needed, with setupWrite, to link an outside doctor's login. */
  roleWrite: 'role.write',
} as const;

/** The only permission of the ready-made "Visiting doctor" role. */
export const VISITING_PERMISSION_CODE = 'ipd.tally.sign';

/** Written after an outside doctor's name wherever Inpatient shows it. */
export const VISITING_SUFFIX = ' (visiting)';

export const VISITING_LIMITS = {
  nameMax: 80,
  registrationMax: 40,
  reasonMax: 160,
} as const;

export const IPD_LIMITS = {
  nameMax: 60,
  prefixMax: 20,
  /** Paise; one crore rupees, well inside the integer column. */
  amountMax: 1_000_000_000,
  bedsPerWardMax: 100,
  bulkWardsMax: 100,
  bulkNumberMax: 9999,
  /** A procedure's code and name, as for the codes and names of the tests list. */
  codeMax: 40,
  itemNameMax: 150,
  codePattern: /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
  /** How many lab tests the move window offers at once. */
  movableShown: 20,
  searchMax: 60,
  /** The list of deposit receipts across patients. */
  receiptsPageSize: 25,
  receiptsMaxSize: 100,
  receiptsMaxPage: 100_000,
  receiptsSearchLength: 60,
  idPattern: /^[A-Za-z0-9_-]{5,60}$/,
} as const;

export const IPD_AUDIT = {
  categoryCreate: 'IPD_CATEGORY_CREATE',
  categoryUpdate: 'IPD_CATEGORY_UPDATE',
  rateCreate: 'IPD_RATE_CREATE',
  wardCreate: 'IPD_WARD_CREATE',
  wardBulkCreate: 'IPD_WARD_BULK_CREATE',
  wardUpdate: 'IPD_WARD_UPDATE',
  bedCreate: 'IPD_BED_CREATE',
  bedUpdate: 'IPD_BED_UPDATE',
  settingsUpdate: 'IPD_SETTINGS_UPDATE',
  admissionCreate: 'IPD_ADMISSION_CREATE',
  admissionUpdate: 'IPD_ADMISSION_UPDATE',
  admissionTimeUpdate: 'IPD_ADMISSION_TIME_UPDATE',
  admissionCancel: 'IPD_ADMISSION_CANCEL',
  // "cancellation", not "cancel": the database files an action with the word CANCEL as a removal
  cancellationRequest: 'IPD_CANCELLATION_REQUEST_CREATE',
  cancellationApprove: 'IPD_CANCELLATION_APPROVE',
  cancellationReject: 'IPD_CANCELLATION_REJECT',
  orderCancellationRequest: 'IPD_ORDER_CANCELLATION_REQUEST_CREATE',
  orderCancellationApprove: 'IPD_ORDER_CANCELLATION_APPROVE',
  orderCancellationReject: 'IPD_ORDER_CANCELLATION_REJECT',
  bedAssignCreate: 'IPD_BED_ASSIGN_CREATE',
  transferCreate: 'IPD_TRANSFER_CREATE',
  bedCleanedUpdate: 'IPD_BED_CLEANED_UPDATE',
  chargePost: 'IPD_CHARGE_POST',
  chargeCreate: 'IPD_CHARGE_CREATE',
  chargeReverse: 'IPD_CHARGE_REVERSE',
  discountCreate: 'IPD_DISCOUNT_CREATE',
  discountReverse: 'IPD_DISCOUNT_REVERSE',
  depositCreate: 'IPD_DEPOSIT_CREATE',
  receiptPrint: 'IPD_DEPOSIT_RECEIPT_PRINT',
  refundRequestCreate: 'IPD_REFUND_REQUEST_CREATE',
  refundApprove: 'IPD_REFUND_APPROVE',
  refundReject: 'IPD_REFUND_REJECT',
  refundDirect: 'IPD_REFUND_DIRECT_CREATE',
  refundLimitUpdate: 'IPD_REFUND_LIMIT_UPDATE',
  tallyCreate: 'IPD_TALLY_CREATE',
  tallyReverse: 'IPD_TALLY_REVERSE',
  tallySign: 'IPD_TALLY_SIGN_UPDATE',
  tallyAdminReverse: 'IPD_TALLY_ADMIN_REVERSE',
  visitFee: 'IPD_VISIT_FEE_UPDATE',
  visitFeeChange: 'IPD_VISIT_FEE_CHANGE',
  billingChange: 'IPD_BILLING_TYPE_CHANGE',
  visitingDoctorCreate: 'IPD_VISITING_DOCTOR_CREATE',
  visitingDoctorUpdate: 'IPD_VISITING_DOCTOR_UPDATE',
  visitingLoginCreate: 'IPD_VISITING_LOGIN_CREATE',
  visitingLoginEnd: 'IPD_VISITING_LOGIN_END',
  procedureCreate: 'IPD_PROCEDURE_CREATE',
  procedureUpdate: 'IPD_PROCEDURE_UPDATE',
  procedurePrice: 'IPD_PROCEDURE_PRICE_UPDATE',
  procedureMove: 'IPD_PROCEDURE_MOVE',
  orderCreate: 'IPD_ORDER_CREATE',
  orderMove: 'IPD_ORDER_MOVE_CREATE',
  orderDone: 'IPD_ORDER_DONE_UPDATE',
  // "cancellation", not "cancel": the database files an action with the word CANCEL as a removal
  orderCancellation: 'IPD_ORDER_CANCELLATION',
  scanNotDone: 'IPD_SCAN_NOT_DONE_UPDATE',
  earlierResultsDaysUpdate: 'IPD_EARLIER_RESULTS_DAYS_UPDATE',
  backDaysUpdate: 'IPD_BACKDATE_DAYS_UPDATE',
} as const;

/**
 * "Results from before this admission" (docs/ipd/earlier-results-plan.md): how far back it looks, one number for
 * the whole hospital (a `hospital_settings` key, each change a new row), and how many rows one "Show more" adds.
 */
export const EARLIER_RESULTS = {
  settingKey: 'ipd.earlier_results_days',
  defaultDays: 30,
  minDays: 1,
  maxDays: 365,
  pageSize: 25,
  maxPages: 40,
} as const;

/**
 * How many days back an admission, a bed move or a corrected admission time may be dated: one number for the
 * whole hospital (a `hospital_settings` key).
 */
export const BACKDATE_DAYS = {
  key: 'ipd.backdate_days',
  defaultValue: 30,
  min: 1,
  max: 90,
} as const;

/** The priced items a tally entry can be. Tests and scans are ordered (Orders), never written in the tally. */
export const TALLY_ITEM_KINDS: ChargeItemKind[] = ['PROCEDURE'];

export const IPD_ORDER_LIMITS = {
  itemsAtOnce: 20,
  noteMax: 300,
  /** Order rows one admission's list shows. */
  listed: 500,
  /** How long a "not done" scan is counted on the dashboard. */
  notDoneHours: 24,
} as const;

/** The reason stored on an outpatient test that was moved to the admission. */
export const movedReason = (ipNumber: string): string => `Moved to admission ${ipNumber}`;

/** The price writer's rule for a procedure: that type only, and no amount in the activity line. */
export const PROCEDURE_PRICES: PriceItemRule = {
  kinds: ['PROCEDURE'],
  action: IPD_AUDIT.procedurePrice,
  amountsInLog: false,
  codeAsLabel: true,
};
