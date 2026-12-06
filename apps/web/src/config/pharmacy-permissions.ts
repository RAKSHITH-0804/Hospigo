/**
 * Every Pharmacy permission code, once (the same list as the API keeps in pharmacy-stock.config.ts). The screens and
 * pages use these names; the API still decides every permission.
 */
export const PHARMACY_PERMISSION = {
  inboxRead: 'pharmacy.inbox.read',
  dispenseWrite: 'pharmacy.dispense.write',
  salesWrite: 'pharmacy.sales.write',
  customersRead: 'pharmacy.customers.read',
  prescriptionsPrint: 'pharmacy.prescriptions.print',
  stockRead: 'pharmacy.stock.read',
  stockReceive: 'pharmacy.stock.receive',
  stockAdjust: 'pharmacy.stock.adjust',
  stockWriteoff: 'pharmacy.stock.writeoff',
  stockAudit: 'pharmacy.stock.audit',
  stockCheck: 'pharmacy.stock.check',
  stockImport: 'pharmacy.stock.import',
  mastersRead: 'pharmacy.masters.read',
  mastersWrite: 'pharmacy.masters.write',
  returnsApprove: 'pharmacy.returns.approve',
  reportsRead: 'pharmacy.reports.read',
  settingsWrite: 'pharmacy.settings.write',
} as const;
