/** Part of the reference catalog (see ./index.ts). One file per module, so two developers never edit the same list. */
import * as billing from './billing';
import * as core from './core';
import * as ipd from './ipd';
import * as opd from './opd';
import * as pharmacy from './pharmacy';
import * as radiology from './radiology';

export type CatalogModule = { code: string; name: string };
export type CatalogPermission = { code: string; description: string };

export const MODULES: readonly CatalogModule[] = [
  ...opd.modules,
  ...ipd.modules,
  ...pharmacy.modules,
  ...core.modules,
  ...radiology.modules,
  ...billing.modules,
];

export const PERMISSIONS: readonly CatalogPermission[] = [
  ...core.permissions,
  ...opd.permissions,
  ...pharmacy.permissions,
  ...radiology.permissions,
  ...ipd.permissions,
];
