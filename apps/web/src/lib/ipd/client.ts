import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import {
  IPD_ROUTE_BASE,
  type BedBoard,
  type DepositOptions,
  type IpdSetup,
  type RoomRates,
  type Rooms,
} from './types';

/** Browser calls to the Next route handlers of the Inpatient screens. Tokens never reach the browser. */
export function ipdGet<T>(path: string, signal?: AbortSignal): Promise<PatientsApiResult<T>> {
  return patientsApi<T>(`${IPD_ROUTE_BASE}/${path}`, signal ? { signal } : {});
}

export function ipdSend<T = { id: string }>(
  method: 'POST' | 'PUT',
  path: string,
  body: object = {},
): Promise<PatientsApiResult<T>> {
  return patientsApi<T>(`${IPD_ROUTE_BASE}/${path}`, { method, body });
}

export const loadSetup = (): Promise<PatientsApiResult<IpdSetup>> => ipdGet<IpdSetup>('setup');
export const loadRooms = (): Promise<PatientsApiResult<Rooms>> => ipdGet<Rooms>('rooms');
export const loadBoard = (): Promise<PatientsApiResult<BedBoard>> => ipdGet<BedBoard>('bed-board');
export const loadRoomRates = (): Promise<PatientsApiResult<RoomRates>> =>
  ipdGet<RoomRates>('room-rates');
export const loadDepositOptions = (): Promise<PatientsApiResult<DepositOptions>> =>
  ipdGet<DepositOptions>('deposit-options');
