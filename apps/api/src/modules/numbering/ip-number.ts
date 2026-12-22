/**
 * The IP (inpatient) number: 2026/0409 (year, slash, a counter of at least 4 digits that keeps growing).
 * It is one of the hospital's number series (IP_ADMISSION), separate from the UHID: one patient keeps one
 * UHID and gets a new IP number at every admission. The format is fixed; a hospital chooses only when the
 * count starts again, and that choice locks after the first number.
 */
import type { UhidResetRule } from '../../generated/prisma';
import type { NumberSeriesFormat } from '../opd-masters/number-series-format';

export const IP_SERIES = 'IP_ADMISSION';

export const IP_NUMBER_WIDTH = 4;
export const IP_NUMBER_SEPARATOR = '/';

export const IP_NUMBER_FORMAT: NumberSeriesFormat = [
  { type: 'YEAR' },
  { type: 'SEPARATOR', text: IP_NUMBER_SEPARATOR },
  { type: 'RUNNING', width: IP_NUMBER_WIDTH },
];

/** When the count starts again: never, every 1 April, or every 1 January. */
export const IP_RESET_CHOICES = ['NEVER', 'FINANCIAL_YEAR', 'CALENDAR_YEAR'] as const;
export type IpResetChoice = (typeof IP_RESET_CHOICES)[number];

/** What a new hospital starts with. */
export const IP_RESET_DEFAULT: IpResetChoice = 'CALENDAR_YEAR';

const CALENDAR_START_MONTH = 1;
const FINANCIAL_START_MONTH = 4;

/**
 * How a choice is kept in number_series_settings. A calendar year is a year that starts in January, so it
 * needs no reset rule of its own: the rule and the month are the two columns the database already locks.
 */
export function ipResetToStored(
  choice: IpResetChoice,
  currentStartMonth: number = CALENDAR_START_MONTH,
): { resetRule: UhidResetRule; fyStartMonth: number } {
  if (choice === 'NEVER') {
    return { resetRule: 'NEVER', fyStartMonth: currentStartMonth };
  }
  return {
    resetRule: 'FINANCIAL_YEAR',
    fyStartMonth: choice === 'CALENDAR_YEAR' ? CALENDAR_START_MONTH : FINANCIAL_START_MONTH,
  };
}

export function storedToIpReset(resetRule: UhidResetRule, fyStartMonth: number): IpResetChoice {
  if (resetRule === 'NEVER') {
    return 'NEVER';
  }
  return fyStartMonth === CALENDAR_START_MONTH ? 'CALENDAR_YEAR' : 'FINANCIAL_YEAR';
}
