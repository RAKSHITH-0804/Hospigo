/** Part of the reference catalog (see ./index.ts). One file per module, so two developers never edit the same list. */
import * as core from './core';
import * as opd from './opd';
import * as pharmacy from './pharmacy';
import * as radiology from './radiology';

export type CatalogModule = { code: string; name: string };
export type CatalogPermission = { code: string; description: string };

export const MODULES: readonly CatalogModule[] = [
  ...opd.modules,
  ...core.modules.filter((m) => m.code === 'IPD'),
  ...pharmacy.modules,
  ...core.modules.filter((m) => m.code === 'LAB'),
  ...radiology.modules,
  ...core.modules.filter((m) => m.code === 'ONLINE_BOOKING'),
];

export const PERMISSIONS: readonly CatalogPermission[] = [
  ...core.permissions,
  ...opd.permissions,
  ...pharmacy.permissions,
  ...radiology.permissions,
];
