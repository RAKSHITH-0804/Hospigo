/** Shapes of the Inpatient API (API paths under /ipd; browser paths under /api/staff/ipd). */
export const IPD_API = {
  setup: '/ipd/setup',
  board: '/ipd/bed-board',
  rooms: '/ipd/rooms',
  dashboard: '/ipd/dashboard',
  doctors: '/ipd/doctors',
  roomRates: '/ipd/room-rates',
  receipts: '/ipd/receipts',
  refundRequests: '/ipd/refund-requests',
  cancellationRequests: '/ipd/cancellation-requests',
  unsignedTally: '/ipd/tally/unsigned',
  visitingPatients: '/ipd/tally/patients',
  procedureItems: '/ipd/procedure-items',
  admissions: '/ipd/admissions',
} as const;

export const IPD_ROUTE_BASE = '/api/staff/ipd';

export type WardGender = 'ANYONE' | 'MALE_ONLY' | 'FEMALE_ONLY';
export type BedStatus = 'AVAILABLE' | 'OCCUPIED' | 'CLEANING';

export type Rate = { ratePaise: number; effectiveFrom: string };

export type RoomCategory = {
  id: string;
  name: string;
  active: boolean;
  ratePaise: number | null;
  next: Rate | null;
  rates: Rate[];
  wardCount: number;
};

export type SetupBed = { id: string; bedNo: number; active: boolean };

export type SetupWard = {
  id: string;
  name: string;
  categoryId: string;
  gender: WardGender;
  active: boolean;
  beds: SetupBed[];
};

export type IpdAmounts = {
  nursingChargePaise: number;
  dutyDoctorChargePaise: number;
  depositIpdPaise: number;
  depositSurgeryPaise: number;
  billAlertPaise: number;
};

/** A number of days that is the hospital's own, with its limits and whether this person changes it. */
export type HospitalDays = { days: number; minDays: number; maxDays: number; canEdit: boolean };

export type IpdSetup = {
  today: string;
  categories: RoomCategory[];
  wards: SetupWard[];
  settings: IpdAmounts;
  visitFees: VisitFee[];
  hasVisitingDoctors?: boolean;
  /** The most an Admin may refund alone for one admission (null: no limit). Only a Super Admin edits it. */
  refundAloneLimit?: { limitPaise: number | null; canEdit: boolean };
  /** How far back "Results from before this admission" looks: one number for the hospital. */
  earlierResults?: HospitalDays;
  /** How far back an admission or a bed move may be dated. */
  backDates?: HospitalDays;
};

/** One earlier test or scan of the patient. It holds no amount. */
export type EarlierResultRow = {
  id: string;
  name: string;
  group: 'SCAN' | 'LAB';
  orderedAt: string;
  doctorName: string | null;
  /** The earlier admission it was raised on; null: outpatient or counter. */
  fromIpNumber: string | null;
  result: string;
  report: { at: string; replaced: boolean } | null;
};

export type EarlierResultsView = {
  days: number;
  cancelled: boolean;
  more: boolean;
  items: EarlierResultRow[];
};

/** A doctor's IPD visit fee in force today, and the next change. Null: none set. */
export type VisitFee = {
  doctorId: string;
  name: string;
  department: string | null;
  feePaise: number | null;
  next: { feePaise: number; effectiveFrom: string } | null;
  visiting?: true;
  cannotSign?: true;
};

export type BoardBed = {
  id: string;
  bedNo: number;
  status: BedStatus;
  occupant: {
    admissionId: string;
    ipNumber: string;
    name: string;
    admittedAt: string;
    billAlert?: boolean;
  } | null;
};

export type WaitingPatient = {
  admissionId: string;
  ipNumber: string;
  name: string;
  uhid: string;
  gender: string | null;
  admittedAt: string;
  billAlert?: boolean;
};

export type BoardWard = {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
  gender: WardGender;
  beds: BoardBed[];
};

/** Room categories and beds with no patient: for the bed picker and the category filter. */
export type Rooms = {
  categories: { id: string; name: string }[];
  wards: {
    id: string;
    name: string;
    categoryId: string;
    gender: WardGender;
    beds: { id: string; bedNo: number; status: BedStatus }[];
  }[];
};

export type BedBoard = {
  categories: { id: string; name: string }[];
  wards: BoardWard[];
  waiting: WaitingPatient[];
};

export type IpdCounts = {
  /** Inpatient orders, each sent only above zero, with the files to open. */
  ordersPending?: number;
  ordersPendingFiles?: { id: string; ipNumber: string }[];
  reportsUnread?: number;
  reportsUnreadFiles?: { id: string; ipNumber: string }[];
  scansNotDone?: number;
  scansNotDoneFiles?: { id: string; ipNumber: string }[];
  bedsInUse: number;
  free: number;
  cleaning: number;
  admittedToday: number;
  waiting: number;
  /** The last 7 days, oldest first; counts only. */
  admissionsByDay: { date: string; count: number }[];
  /** Only for who may see charges: since the hospital's midnight. */
  money?: { depositsPaise: number; refundsPaise: number; discountsPaise: number };
  /** Only for who may approve refunds: requests that someone else made. */
  refundsToApprove?: number;
  /** Only for who may cancel: admissions that another person asked to have cancelled. */
  cancellationsToApprove?: number;
  /** Only for who may approve discounts: admissions whose discounts are more than their charges. */
  discountsAboveCharges?: number;
  /** The first of those admissions. */
  discountAdmissions?: { id: string; ipNumber: string }[];
  /** Only for who may set up fees: waiting visits whose doctor has no visit fee. */
  visitsWithoutFee?: number;
  /** Only for who may write or sign the tally. */
  tallyDaysToSign?: number;
  /** Days of outside doctors who cannot sign here (not in the number above). */
  tallyDaysNoSigner?: number;
  /** True when those are the days of the signing doctor who asks, not of the whole branch. */
  tallyDaysMine?: boolean;
};

/** Today's rate per day of each room category (read with ipd.admissions.create or ipd.beds.allot). */
export type RoomRates = {
  items: { categoryId: string; name: string; ratePaise: number | null }[];
};

export type IpdDoctor = {
  id: string;
  name: string;
  department: string | null;
  /** An outside doctor of the hospital's list. */
  visiting?: true;
  /** Outside doctor with no working login: nothing written for them can be signed. */
  cannotSign?: true;
};

/** The hospital's outside doctors, as IPD setup lists them. */
export type VisitingDoctorList = {
  /** Set-up right in every branch: may switch a doctor off or on. */
  canEdit: boolean;
  /** Super Admin: may link and unlink a login. */
  canLink: boolean;
  logins: { userId: string; name: string; email: string }[];
  items: {
    id: string;
    name: string;
    phone: string;
    registrationNo: string | null;
    active: boolean;
    login: { userId: string; name: string; email: string } | null;
    canSignHere: boolean;
  }[];
};

/** The patients of an outside doctor's own login. */
export type VisitingPatients = {
  items: {
    admissionId: string;
    ipNumber: string;
    patientName: string;
    bed: BedPlace | null;
    consultant: boolean;
  }[];
};

export type AdmissionStatus = 'ADMITTED' | 'DISCHARGE_REQUESTED' | 'DISCHARGED' | 'CANCELLED';

export type BedPlace = {
  bedId: string;
  wardName: string;
  bedNo: number;
  bedsInWard: number;
  categoryName: string;
};

export type AdmissionListItem = {
  id: string;
  ipNumber: string;
  patientName: string;
  uhid: string;
  consultantName: string;
  admittedAt: string;
  status: AdmissionStatus;
  insured: boolean;
  bed: BedPlace | null;
  /** Deposit money held; only for who may see charges. */
  depositPaise?: number;
  /** The charges reached the alert amount; only for who may see charges. */
  billAlert?: boolean;
};

export type AdmissionList = {
  items: AdmissionListItem[];
  total: number;
  /** Insured patients in hospital now, whatever the filters say. */
  insuredInHospital: number;
  /** Deposit money held for the patients in hospital; only for who may see charges. */
  depositsHeldPaise?: number;
  page: number;
  pageSize: number;
};

export type Undone = { at: string; by: string; reason: string | null; bySystem: boolean };

export type AccountCharge = {
  id: string;
  kind: string;
  source: 'DAILY' | 'TALLY' | 'MANUAL' | 'ORDER';
  date: string;
  description: string;
  quantity: number;
  unitPricePaise: number;
  amountPaise: number;
  reversed: Undone | null;
};

/** The money account of an admission. All amounts are integer paise. */
export type AccountView = {
  open: boolean;
  /** The billing type in force now. */
  insured?: boolean;
  admittedOn: string;
  today: string;
  postedPaise: number;
  /** What the finished days would still add (or take back) when brought up to date. */
  pendingPaise: number;
  chargesPaise: number;
  discountPaise: number;
  balancePaise: number;
  discountAboveCharges: boolean;
  /** The amount the branch is alerted at (0: none) and whether this account has reached it. */
  billAlertPaise: number;
  billAlert: boolean;
  depositPaise: number;
  refundedPaise: number;
  /** Deposits taken less what was refunded. */
  depositHeldPaise: number;
  /** Balance less the deposit held; negative when more is held than is owed. */
  toPayPaise: number;
  deposits: Deposit[];
  /** What a new refund request may still ask for. */
  refundablePaise: number;
  /** Only for a Super Admin or Admin who may refund alone, with no second approval. */
  refundAlone?: { limitPaise: number | null; maxPaise: number; waitingPaise: number };
  refunds: { id: string; amountPaise: number; mode: string; at: string; by: string }[];
  refundRequests: RefundRequest[];
  /** Tally entries waiting for a signature: not counted until signed. */
  unsigned: {
    id: string;
    date: string;
    kind: TallyKind;
    itemName: string | null;
    doctorName: string;
    quantity: number;
    reversal: boolean;
    cannotSign?: true;
  }[];
  pending: { date: string; kind: string; amountPaise: number }[];
  charges: AccountCharge[];
  discounts: {
    id: string;
    amountPaise: number;
    reason: string;
    at: string;
    by: string;
    reversed: Undone | null;
  }[];
};

export type Deposit = {
  /** The receipt. */
  id: string;
  receiptNumber: string;
  amountPaise: number;
  mode: string;
  referenceNo: string | null;
  at: string;
  by: string;
};

export type TallyKind = 'VISIT' | 'PROCEDURE';

export type TallyEntry = {
  id: string;
  date: string;
  kind: TallyKind;
  itemName: string | null;
  quantity: number;
  doctorId: string;
  doctorName: string;
  enteredBy: string;
  enteredAt: string;
  reversesId: string | null;
  reason: string | null;
  reversedById: string | null;
  /** byAdmin: an Admin took a signed entry back without its doctor, for this reason. */
  signed: { by: string; at: string; byAdmin?: true; reason?: string | null } | null;
  mine: boolean;
  canSign: boolean;
  /** An Admin may take this charged entry back without the doctor. */
  canTakeBack?: boolean;
  /** Only for who may see charges; null when no fee or price is set. */
  amountPaise?: number | null;
  cannotSign?: true;
  /** A visit of an outside doctor whose amount may be set by who approves discounts. */
  canChangeFee?: true;
  /** Only for who may see charges: the latest change of this visit's amount. */
  feeChange?: { fromPaise: number; toPaise: number; by: string; at: string; reason: string };
};

export type TallyView = {
  open: boolean;
  admittedOn: string;
  today: string;
  entries: TallyEntry[];
};

/** The heading an item is picked under on the tally. */
export type TallyItemGroup = 'PROCEDURE' | 'SCAN' | 'LAB';

export type Procedure = { id: string; name: string; group: TallyItemGroup; pricePaise?: number };

/** An inpatient procedure item as IPD setup lists it. Prices are shared by all branches. */
export type ProcedureItem = {
  id: string;
  code: string;
  name: string;
  active: boolean;
  /** Used items keep their name. */
  used: boolean;
  pricePaise: number | null;
  next: { pricePaise: number; effectiveFrom: string } | null;
};

/** `canEdit`: the caller holds the setup right in every branch. */
export type ProcedureList = { today: string; canEdit: boolean; items: ProcedureItem[] };

export type ProcedurePrices = {
  items: { id: string; amountPaise: number; effectiveFrom: string; createdByName: string | null }[];
};

/** A lab test that can be moved to procedures, with the OPD orders still waiting for it (all branches). */
export type MovableTest = {
  id: string;
  code: string;
  name: string;
  active: boolean;
  pricePaise: number | null;
  waitingOrders: number;
};

export type UnsignedDay = {
  admissionId: string;
  ipNumber: string;
  patientName: string;
  bed: BedPlace | null;
  date: string;
  entries: {
    id: string;
    kind: TallyKind;
    itemName: string | null;
    quantity: number;
    reversal: boolean;
    /** Why it is taken back. */
    reason: string | null;
  }[];
};

/** `more`: only the first entries are here; the rest appear once these are signed. */
export type UnsignedTally = { doctor: boolean; days: UnsignedDay[]; more?: boolean };

export type RefundStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED';

export type RefundRequest = {
  id: string;
  amountPaise: number;
  reason: string;
  status: RefundStatus;
  at: string;
  by: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
  refundNumber: string | null;
  /** Refunded by one person, with no second approval. */
  direct?: boolean;
};

/** How a refund by one person would go back. */
export type RefundSplit = {
  amountPaise: number;
  lines: { modeCode: string; modeName: string; requiresReference: boolean; amountPaise: number }[];
};

/** A request on the approvals screen. */
export type DecidedRefund = {
  id: string;
  admissionId: string;
  ipNumber: string;
  patientName: string;
  amountPaise: number;
  reason: string;
  status: RefundStatus;
  requestedAt: string;
  requestedBy: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
  refundNumber: string | null;
  /** Refunded by one person, with no second approval. */
  direct?: boolean;
};

export type WaitingRefund = DecidedRefund & {
  /** The caller asked for it, so someone else must decide. */
  mine: boolean;
  depositPaise: number;
  /** Where the money would go back. */
  lines: { modeCode: string; modeName: string; requiresReference: boolean; amountPaise: number }[];
};

export type RefundList = {
  counts: { waiting: number; approvedThisMonth: number; rejectedThisMonth: number };
  waiting: WaitingRefund[];
  decided: DecidedRefund[];
  /** Only the latest decisions are here. */
  moreDecided?: boolean;
};

export type DepositMode = { code: string; name: string; requiresReference: boolean };

/** What the deposit box needs. A suggested amount of 0 means none is set. */
export type DepositOptions = {
  modes: DepositMode[];
  suggestedPaise: number;
  suggestedSurgeryPaise: number;
};

export type DepositReceipt = {
  receiptNumber: string;
  at: string;
  amountPaise: number;
  modes: { name: string; referenceNo: string | null }[];
  receivedBy: string;
  ipNumber: string;
  patientName: string;
  uhid: string;
  attenderName: string | null;
  attenderRelation: string | null;
};

export type AdmissionChange = {
  id: string;
  at: string;
  by: string;
  reason: string | null;
  fields: { field: string; old: string | boolean | null; new: string | boolean | null }[];
};

export type CancelRequestStatus = 'REQUESTED' | 'APPROVED' | 'DECLINED' | 'CLOSED';

export type AdmissionCancelRequest = {
  id: string;
  status: CancelRequestStatus;
  reason: string;
  at: string;
  by: string;
  decidedAt: string | null;
  decidedBy: string | null;
  note: string | null;
};

export type DecidedCancel = {
  id: string;
  admissionId: string;
  ipNumber: string;
  patientName: string;
  reason: string;
  status: CancelRequestStatus;
  requestedAt: string;
  requestedBy: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
  /** The test or scan asked about; null when it is the admission. */
  orderName: string | null;
};

export type WaitingCancel = DecidedCancel & {
  /** Asked for by the caller, who therefore cannot decide it. */
  mine: boolean;
  bed: BedPlace | null;
  /** Only for who may see charges: what approving takes back. */
  dailyChargesPaise?: number;
  /** An order request, for who may see charges: what comes off. */
  orderPricePaise?: number;
  /** Tally entries no doctor can sign once the admission is cancelled. */
  unsignedTally: number;
};

export type CancelList = {
  counts: { waiting: number; approvedThisMonth: number; declinedThisMonth: number };
  waiting: WaitingCancel[];
  decided: DecidedCancel[];
  moreDecided?: boolean;
};

export type AdmissionFile = {
  /** Tests and scans ordered and not finished; sent only above zero. */
  pendingOrders?: number;
  id: string;
  ipNumber: string;
  status: AdmissionStatus;
  /** The corrected time when there is one. */
  admittedAt: string;
  recordedAdmittedAt: string | null;
  /** Sent back with an edit: one made from an old screen is refused. */
  version: number;
  cancelled: { at: string; by: string; reason: string } | null;
  /** Requests to cancel, the latest first. */
  cancelRequests?: AdmissionCancelRequest[];
  changes: AdmissionChange[];
  source: string;
  reason: string;
  referredBy: string | null;
  mlc: boolean;
  insured: boolean;
  insurerName: string | null;
  policyNumber: string | null;
  attender: {
    name: string | null;
    relation: string | null;
    phone: string | null;
    address: string | null;
  };
  patient: {
    id: string;
    name: string;
    uhid: string;
    gender: string | null;
    ageYears: number | null;
    phone: string | null;
  };
  consultantId: string;
  consultantName: string;
  consultantCannotSign?: true;
  bed: BedPlace | null;
  history: (BedPlace & { id: string; from: string; to: string | null; reason: string | null })[];
};

export type OrderStatus =
  'WAITING' | 'IN_PROGRESS' | 'DONE' | 'REPORT_READY' | 'NOT_DONE' | 'CANCELLED';

export type OrderGroup = 'SCAN' | 'LAB';

/** A test or scan raised from the patient file. `pricePaise` only with ipd.charges.read. */
export type IpdOrderRow = {
  id: string;
  chargeItemId: string;
  name: string;
  group: OrderGroup;
  orderedAt: string;
  orderedBy: string;
  doctorName: string;
  note: string | null;
  emergency: boolean;
  status: OrderStatus;
  pricePaise?: number;
  done: { by: string; at: string } | null;
  cancelled: { by: string; at: string; reason: string } | null;
  canMarkDone: boolean;
  canCancel: boolean;
  /** Who orders does not cancel: they ask, and an Admin decides. */
  canAskCancel: boolean;
  /** A finished scan, shown to who could otherwise cancel or ask. */
  doneScanNoCancel: boolean;
  /** The latest request to cancel this order. */
  cancelRequest: {
    status: CancelRequestStatus;
    reason: string;
    by: string;
    at: string;
    decidedBy: string | null;
    decidedAt: string | null;
    note: string | null;
  } | null;
  hasReport: boolean;
  reportOpened: boolean;
};

export type OrdersView = {
  open: boolean;
  orders: IpdOrderRow[];
  canRaise: boolean;
  doctors?: IpdDoctor[];
  consultantId?: string;
  myDoctorId?: string | null;
  waitingOpd?: { orderId: string; name: string; group: OrderGroup; orderedAt: string }[];
};

/** A test or scan that may be ordered, with what is already there for this patient. */
export type OrderItem = {
  id: string;
  code: string;
  name: string;
  group: OrderGroup;
  pricePaise?: number;
  alreadyOrdered: boolean;
  inTally: boolean;
  paidScanBill: string | null;
  partRefundedScanBill: string | null;
  paidTestBill: string | null;
  waitingOpd: boolean;
};
