/** Shapes of the Inpatient API (API paths under /ipd; browser paths under /api/staff/ipd). */
export const IPD_API = {
  setup: '/ipd/setup',
  board: '/ipd/bed-board',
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

export type IpdSetup = {
  today: string;
  categories: RoomCategory[];
  wards: SetupWard[];
  settings: IpdAmounts;
};

export type BoardBed = { id: string; bedNo: number; status: BedStatus };

export type BoardWard = {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
  gender: WardGender;
  beds: BoardBed[];
};

export type BedBoard = {
  categories: { id: string; name: string }[];
  wards: BoardWard[];
};
