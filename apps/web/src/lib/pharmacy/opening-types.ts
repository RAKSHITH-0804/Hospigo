/** The opening stock import (P1c(b)): what the API sends and the routes the browser calls. */

export const PHARMACY_OPENING_ROUTES = {
  list: '/api/staff/pharmacy/stock/opening-imports',
  template: '/api/staff/pharmacy/stock/opening-imports/template',
} as const;

export type OpeningStatus = 'PREVIEW' | 'POSTED' | 'UNDONE';

export type OpeningImport = {
  id: string;
  status: OpeningStatus;
  period: number | null;
  fileName: string;
  totalRows: number;
  errorRows: number;
  okRows: number;
  totalPaise: number;
  createdAt: string;
  postedAt: string | null;
  undoneAt: string | null;
  /** Has this branch already posted an opening import for the current financial year? */
  postedForPeriod?: boolean;
};

export type OpeningRow = {
  rowNumber: number;
  raw: Record<string, string>;
  errorCode: string | null;
  errorField: string | null;
};

export type OpeningDetail = OpeningImport & {
  rows: { total: number; page: number; pageSize: number; items: OpeningRow[] };
};

export type OpeningList = { total: number; page: number; pageSize: number; items: OpeningImport[] };
