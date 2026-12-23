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
} as const;

export const IPD_LIMITS = {
  nameMax: 60,
  prefixMax: 20,
  /** Paise; one crore rupees, well inside the integer column. */
  amountMax: 1_000_000_000,
  bedsPerWardMax: 100,
  bulkWardsMax: 100,
  bulkNumberMax: 9999,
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
  tallyCreate: 'IPD_TALLY_CREATE',
  tallyReverse: 'IPD_TALLY_REVERSE',
  tallySign: 'IPD_TALLY_SIGN_UPDATE',
  tallyAdminReverse: 'IPD_TALLY_ADMIN_REVERSE',
  visitFee: 'IPD_VISIT_FEE_UPDATE',
} as const;
