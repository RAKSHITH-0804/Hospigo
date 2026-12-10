import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { hospitalZone } from '../pharmacy-stock/engine/stock-time';
import { invalid, notFound } from '../pharmacy-stock/pharmacy-errors';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import {
  PHARMACY_MODULE_CODE,
  PHARMACY_PERMISSION as P,
} from '../pharmacy-stock/pharmacy-stock.config';
import { BILL_THANKS, renderBillText } from './pharmacy-bill-text';
import { divRound } from './pharmacy-sale-pricing';

export const PRINT_AUDIT = {
  print: { action: 'PHARMACY_BILL_PRINT', entityType: 'pharmacy_sales' },
} as const;
const LAYOUTS = ['BILL', 'A4', 'A5', 'TEXT'] as const;
type Layout = (typeof LAYOUTS)[number];

const dateText = (d: Date, zone: string) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
    .formatToParts(d)
    .reduce<Record<string, string>>((m, p) => ({ ...m, [p.type]: p.value }), {});
  return `${parts.day}-${parts.month}-${parts.year}`;
};
const timeText = (d: Date, zone: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
const expiryText = (d: Date) =>
  `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCFullYear() % 100).padStart(2, '0')}`;

/**
 * Pharmacy Part 11: everything a bill print needs, in one answer, for A4, A5 or the plain text layout. The person who
 * made the bill, or anyone with pharmacy.sales.read, may print it. Every print is logged; a bill printed before says
 * DUPLICATE. Hospital, branch and user come from the token only.
 */
@Injectable()
export class PharmacyBillPrintService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    @Inject(CLOCK) private readonly _clock: Clock,
  ) {}

  async printData(actor: PharmacyActor, saleId: string, layoutParam: string | undefined) {
    if (layoutParam !== undefined && !(LAYOUTS as readonly string[]).includes(layoutParam)) {
      return invalid('layout', 'LAYOUT_INVALID');
    }
    const canRead = await this.access.can(P.salesRead, actor.branchId, PHARMACY_MODULE_CODE);
    return this.tenantDb.withTenant(async (tx) => {
      const sale = await tx.pharmacySale.findFirst({
        where: { id: saleId, tenantId: actor.tenantId, branchId: actor.branchId },
      });
      if (!sale || (!canRead && sale.billedBy !== actor.userId)) return notFound();
      const [lines, profile, settings, user, zone, earlier] = await Promise.all([
        tx.pharmacySaleLine.findMany({
          where: { tenantId: actor.tenantId, saleId },
          orderBy: { lineNo: 'asc' },
        }),
        tx.pharmacyBusinessProfile.findFirstOrThrow({
          where: { tenantId: actor.tenantId, id: sale.profileId },
        }),
        tx.pharmacySettings.findUnique({ where: { tenantId: actor.tenantId } }),
        tx.user.findFirst({
          where: { tenantId: actor.tenantId, id: sale.billedBy },
          select: { displayName: true },
        }),
        hospitalZone(tx, actor.tenantId),
        tx.auditLog.count({
          where: { tenantId: actor.tenantId, action: PRINT_AUDIT.print.action, entityId: saleId },
        }),
      ]);
      // read-only extras for the printed bill: the patient's UHID and how it was paid
      const [patient, paymentRows] = await Promise.all([
        sale.patientId
          ? tx.patient.findFirst({
              where: { tenantId: actor.tenantId, id: sale.patientId },
              select: { uhid: true },
            })
          : Promise.resolve(null),
        tx.pharmacySalePayment.findMany({
          where: { tenantId: actor.tenantId, saleId },
          orderBy: { paidAt: 'asc' },
        }),
      ]);
      const modes = await tx.paymentMode.findMany({
        where: { tenantId: actor.tenantId, id: { in: paymentRows.map((p) => p.paymentModeId) } },
        select: { id: true, name: true },
      });
      const modeName = new Map(modes.map((m) => [m.id, m.name]));
      const payments = paymentRows.map((p) => ({
        modeName: modeName.get(p.paymentModeId) ?? '',
        amountPaise: p.amountPaise,
        referenceNo: p.referenceNo,
      }));
      const balanceDuePaise = Math.max(0, sale.totalPaise - sale.paidPaise);
      const licences = await tx.pharmacyDrugLicence.findMany({
        where: { tenantId: actor.tenantId, profileId: profile.id, active: true },
        orderBy: { createdAt: 'asc' },
      });
      const asked: Layout =
        (layoutParam as Layout | undefined) ?? (settings?.printPaperDefault as Layout) ?? 'BILL';
      // the printed bill is one size, 211 x 147 mm landscape (A4 and A5 are old settings); the plain text stays
      const layout: Layout = asked === 'TEXT' ? 'TEXT' : 'BILL';
      const chars = settings?.textCharsPerLine ?? 80;
      const header = {
        legalName: profile.legalName,
        addressLines: [
          profile.addressLine1,
          profile.addressLine2,
          [profile.city, profile.state, profile.pincode].filter(Boolean).join(', ') || null,
        ].filter((x, i, all): x is string => !!x && all.indexOf(x) === i),
        phone: profile.phone,
        email: profile.email,
        gstin: profile.gstin,
        licences: licences.map((l) => `${l.label} ${l.number}`),
      };
      const rows = lines.map((l) => ({
        quantity: l.quantityEntered,
        unit: l.unitLevel,
        medicineName: l.medicineName,
        manufacturer: l.manufacturer,
        batchNumber: l.batchNumber,
        expiryText: expiryText(l.expiryDate),
        // Rate = the price of ONE unit without GST (what the Sukshema bill shows); Amount = the line total with GST
        ratePaise: divRound(l.taxablePaise, l.quantityEntered),
        taxablePaise: l.taxablePaise,
        gstRateBp: l.gstRateBp,
        gstPaise: l.gstPaise,
        lineTotalPaise: l.lineTotalPaise,
      }));
      const duplicate = earlier > 0;
      const base = {
        layout,
        duplicate,
        header,
        saleNumber: sale.saleNumber,
        dateText: dateText(sale.createdAt, zone),
        timeText: timeText(sale.createdAt, zone),
        customerName: sale.saleKind === 'DEPARTMENT_SUPPLY' ? sale.customerName : sale.customerName,
        patientUhid: patient?.uhid ?? null,
        payments,
        balanceDuePaise,
        thanksText: BILL_THANKS,
        doctorName: sale.doctorName,
        departmentName: sale.departmentName,
        billedByName: user?.displayName ?? null,
        footerText: profile.footerText,
        lines: rows,
        gstPaise: sale.gstPaise,
        taxablePaise: sale.taxablePaise,
        discountPaise: sale.discountPaise,
        roundOffPaise: sale.roundOffPaise,
        totalPaise: sale.totalPaise,
        charsPerLine: chars,
      };
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: PRINT_AUDIT.print.action,
          entityType: PRINT_AUDIT.print.entityType,
          entityId: saleId,
          reason: 'Pharmacy bill printed',
          metadata: { layout, duplicate },
        },
      });
      const text =
        layout === 'TEXT'
          ? renderBillText(
              {
                legalName: header.legalName,
                addressLines: header.addressLines,
                gstin: header.gstin,
                licences: header.licences,
                phone: header.phone,
                saleNumber: base.saleNumber,
                dateText: base.dateText,
                timeText: base.timeText,
                customerName: base.customerName,
                patientUhid: base.patientUhid,
                payments: base.payments,
                balanceDuePaise: base.balanceDuePaise,
                doctorName: base.doctorName,
                departmentName: base.departmentName,
                duplicate,
                lines: rows,
                gstPaise: base.gstPaise,
                discountPaise: base.discountPaise,
                roundOffPaise: base.roundOffPaise,
                totalPaise: base.totalPaise,
                billedByName: base.billedByName,
                footerText: base.footerText,
              },
              chars,
            )
          : null;
      return { ...base, text };
    });
  }
}
