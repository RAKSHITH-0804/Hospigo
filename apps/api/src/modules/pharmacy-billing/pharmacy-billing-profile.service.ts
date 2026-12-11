import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { financialYearOf, hospitalToday, hospitalZone } from '../pharmacy-stock/engine/stock-time';
import { conflict, invalid, notFound, parsed } from '../pharmacy-stock/pharmacy-errors';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { formatPoNumber } from '../pharmacy-stock/pharmacy-po-number';
import { PHARMACY_BILLING_AUDIT as AUDIT } from './pharmacy-billing.config';
import { parseBillingSettings, parseLicence, parseProfile } from './pharmacy-billing-profile.rules';

const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Pharmacy P8: the business profile of a branch (or the hospital default), its drug licences and the billing settings. */
@Injectable()
export class PharmacyBillingProfileService {
  constructor(
    private readonly tenantDb: TenantDb,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async audit(
    tx: TenantTx,
    actor: PharmacyActor,
    what: { action: string; entityType: string },
    id: string,
    reason: string,
    metadata: Record<string, string | number | boolean>,
  ) {
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        branchId: actor.branchId,
        action: what.action,
        entityType: what.entityType,
        entityId: id,
        reason,
        metadata,
      },
    });
  }

  private view(
    p: Awaited<ReturnType<TenantTx['pharmacyBusinessProfile']['findFirstOrThrow']>>,
    licences: Array<{
      id: string;
      label: string;
      number: string;
      validFrom: Date | null;
      validTo: Date | null;
      active: boolean;
    }>,
  ) {
    return {
      id: p.id,
      branchId: p.branchId,
      legalName: p.legalName,
      addressLine1: p.addressLine1,
      addressLine2: p.addressLine2,
      city: p.city,
      state: p.state,
      pincode: p.pincode,
      phone: p.phone,
      email: p.email,
      gstin: p.gstin,
      billNumberFormat: p.billNumberFormat,
      creditNoteNumberFormat: p.creditNoteNumberFormat,
      receiptNumberFormat: p.receiptNumberFormat,
      footerText: p.footerText,
      active: p.active,
      licences: licences.map((l) => ({
        id: l.id,
        label: l.label,
        number: l.number,
        validFrom: isoDate(l.validFrom),
        validTo: isoDate(l.validTo),
        active: l.active,
      })),
    };
  }

  /** The profile of this branch and the hospital default (either may be null), and which one bills here. */
  async get(actor: PharmacyActor) {
    return this.tenantDb.withTenant(async (tx) => {
      const rows = await tx.pharmacyBusinessProfile.findMany({
        where: {
          tenantId: actor.tenantId,
          OR: [{ branchId: actor.branchId }, { branchId: null }],
        },
      });
      const licences = await tx.pharmacyDrugLicence.findMany({
        where: { tenantId: actor.tenantId, profileId: { in: rows.map((r) => r.id) } },
        orderBy: { createdAt: 'asc' },
      });
      const build = (p: (typeof rows)[number] | undefined) =>
        p
          ? this.view(
              p,
              licences.filter((l) => l.profileId === p.id),
            )
          : null;
      const branch = rows.find((r) => r.branchId === actor.branchId);
      const hospital = rows.find((r) => r.branchId === null);
      const effective = branch?.active ? branch : hospital?.active ? hospital : undefined;
      return {
        branch: build(branch),
        hospitalDefault: build(hospital),
        effectiveProfileId: effective?.id ?? null,
      };
    });
  }

  /** Replace the profile of a branch (or the default when branchId is null). Needs a branch the token may use. */
  async put(actor: PharmacyActor, body: unknown) {
    const { branchId, fields } = parsed(() => parseProfile(body));
    return this.tenantDb.withTenant(async (tx) => {
      if (branchId !== null) {
        const branch = await tx.branch.findFirst({
          where: { tenantId: actor.tenantId, id: branchId },
          select: { id: true },
        });
        if (!branch) return notFound();
      }
      const existing = await tx.pharmacyBusinessProfile.findFirst({
        where: { tenantId: actor.tenantId, branchId },
      });
      const data = { ...fields };
      let id: string;
      if (existing) {
        id = existing.id;
        await tx.pharmacyBusinessProfile.update({ where: { id }, data });
      } else {
        const created = await tx.pharmacyBusinessProfile.create({
          data: { ...data, tenantId: actor.tenantId, branchId },
        });
        id = created.id;
      }
      await this.audit(tx, actor, AUDIT.profile, id, 'Pharmacy business profile saved', {
        scope: branchId === null ? 'hospital' : 'branch',
        created: !existing,
        fields: Object.keys(fields).join(','),
      });
      const p = await tx.pharmacyBusinessProfile.findFirstOrThrow({ where: { id } });
      const licences = await tx.pharmacyDrugLicence.findMany({
        where: { tenantId: actor.tenantId, profileId: id },
        orderBy: { createdAt: 'asc' },
      });
      return this.view(p, licences);
    });
  }

  async addLicence(actor: PharmacyActor, profileId: string, body: unknown) {
    const input = parsed(() => parseLicence(body, false));
    return this.tenantDb.withTenant(async (tx) => {
      const profile = await tx.pharmacyBusinessProfile.findFirst({
        where: { tenantId: actor.tenantId, id: profileId },
        select: { id: true },
      });
      if (!profile) return notFound();
      const dup = await tx.pharmacyDrugLicence.findFirst({
        where: { tenantId: actor.tenantId, profileId, number: input.number },
        select: { id: true },
      });
      if (dup) return conflict('LICENCE_EXISTS');
      const row = await tx.pharmacyDrugLicence.create({
        data: {
          tenantId: actor.tenantId,
          profileId,
          label: input.label!,
          number: input.number!,
          validFrom: input.validFrom ? new Date(`${input.validFrom}T00:00:00Z`) : null,
          validTo: input.validTo ? new Date(`${input.validTo}T00:00:00Z`) : null,
          active: input.active ?? true,
        },
      });
      await this.audit(tx, actor, AUDIT.licence, row.id, 'Pharmacy drug licence added', {
        label: row.label,
      });
      return { id: row.id };
    });
  }

  async changeLicence(actor: PharmacyActor, id: string, body: unknown) {
    const input = parsed(() => parseLicence(body, true));
    if (Object.keys(input).length === 0) return invalid('body', 'NOTHING_TO_CHANGE');
    return this.tenantDb.withTenant(async (tx) => {
      const row = await tx.pharmacyDrugLicence.findFirst({
        where: { tenantId: actor.tenantId, id },
      });
      if (!row) return notFound();
      const validFrom = input.validFrom !== undefined ? input.validFrom : isoDate(row.validFrom);
      const validTo = input.validTo !== undefined ? input.validTo : isoDate(row.validTo);
      if (validFrom && validTo && validTo < validFrom) return invalid('validTo', 'DATES_ORDER');
      if (input.number && input.number !== row.number) {
        const dup = await tx.pharmacyDrugLicence.findFirst({
          where: { tenantId: actor.tenantId, profileId: row.profileId, number: input.number },
          select: { id: true },
        });
        if (dup) return conflict('LICENCE_EXISTS');
      }
      await tx.pharmacyDrugLicence.update({
        where: { id },
        data: {
          ...(input.label !== undefined ? { label: input.label } : {}),
          ...(input.number !== undefined ? { number: input.number } : {}),
          ...(input.validFrom !== undefined
            ? { validFrom: input.validFrom ? new Date(`${input.validFrom}T00:00:00Z`) : null }
            : {}),
          ...(input.validTo !== undefined
            ? { validTo: input.validTo ? new Date(`${input.validTo}T00:00:00Z`) : null }
            : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
        },
      });
      await this.audit(tx, actor, AUDIT.licence, id, 'Pharmacy drug licence changed', {
        fields: Object.keys(input).join(','),
      });
      return { id };
    });
  }

  /** What a number format would give next year-to-date (no number is used). */
  async preview(actor: PharmacyActor, body: unknown) {
    const r = parsed(() =>
      parseProfile({
        legalName: 'x',
        addressLine1: 'x',
        ...(body as object),
      }),
    );
    return this.tenantDb.withTenant(async (tx) => {
      const zone = await hospitalZone(tx, actor.tenantId);
      const fy = financialYearOf(hospitalToday(this.clock.now(), zone));
      const f = r.fields;
      return {
        financialYear: fy,
        bill: f.billNumberFormat ? formatPoNumber(f.billNumberFormat, fy, 1) : null,
        creditNote: f.creditNoteNumberFormat
          ? formatPoNumber(f.creditNoteNumberFormat, fy, 1)
          : null,
        receipt: f.receiptNumberFormat ? formatPoNumber(f.receiptNumberFormat, fy, 1) : null,
      };
    });
  }

  // ------------------------------------------------------------------------------------------ billing settings

  private async settingsOf(tx: TenantTx, tenantId: string) {
    const row = await tx.pharmacySettings.findUnique({
      where: { tenantId },
      select: {
        roundingMode: true,
        gstOnDiscountedPrice: true,
        printPaperDefault: true,
        textCharsPerLine: true,
        defaultExpiryStopMonths: true,
        creditLimitDefaultPaise: true,
        allowOfferStacking: true,
        returnMaxDays: true,
        returnNeedsApproval: true,
        requireOpenShift: true,
      },
    });
    return {
      roundingMode: row?.roundingMode ?? 'NONE',
      gstOnDiscountedPrice: row?.gstOnDiscountedPrice ?? true,
      printPaperDefault: row?.printPaperDefault ?? 'A5',
      textCharsPerLine: row?.textCharsPerLine ?? 80,
      defaultExpiryStopMonths: row?.defaultExpiryStopMonths ?? 3,
      creditLimitDefaultPaise: row?.creditLimitDefaultPaise ?? null,
      allowOfferStacking: row?.allowOfferStacking ?? false,
      returnMaxDays: row?.returnMaxDays ?? null,
      returnNeedsApproval: row?.returnNeedsApproval ?? false,
      requireOpenShift: row?.requireOpenShift ?? false,
    };
  }

  async getSettings(actor: PharmacyActor) {
    return this.tenantDb.withTenant((tx) => this.settingsOf(tx, actor.tenantId));
  }

  async putSettings(actor: PharmacyActor, body: unknown) {
    const patch = parsed(() => parseBillingSettings(body));
    return this.tenantDb.withTenant(async (tx) => {
      await tx.pharmacySettings.upsert({
        where: { tenantId: actor.tenantId },
        create: { tenantId: actor.tenantId, ...patch },
        update: patch,
      });
      await this.audit(
        tx,
        actor,
        AUDIT.settings,
        actor.tenantId,
        'Pharmacy billing settings changed',
        {
          fields: Object.keys(patch).join(','),
        },
      );
      return this.settingsOf(tx, actor.tenantId);
    });
  }
}
