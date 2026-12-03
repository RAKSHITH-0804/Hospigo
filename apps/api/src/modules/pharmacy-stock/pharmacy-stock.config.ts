/** One place for the codes the Pharmacy API and its tests share. */

/** The module code in the Modules matrix (HQ switches it on per hospital and branch). */
export const PHARMACY_MODULE_CODE = 'PHARMACY';

/** Every Pharmacy permission code starts with this. */
export const PHARMACY_PERMISSION_PREFIX = 'pharmacy.';

/** The code the health route needs (any stock-using Pharmacy role holds it). */
export const PHARMACY_HEALTH_PERMISSION = 'pharmacy.stock.read';
