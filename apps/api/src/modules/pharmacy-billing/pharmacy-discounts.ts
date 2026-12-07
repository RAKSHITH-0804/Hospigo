import type { TenantTx } from '../../database/tenant-db';
import { PharmacyErrorCode, invalid, pharmacyError } from '../pharmacy-stock/pharmacy-errors';
import { divRound, splitGst, spreadAmount } from './pharmacy-sale-pricing';
import type { SaleInput } from './pharmacy-sales.rules';

/** What the discount step needs of a priced line, and what it fills in. */
export type DiscountLine = {
  inputIndex: number;
  medicine: { id: string; form: string | null; gstRateBp: number };
  amountPaise: number;
  discountPaise: number;
  discountReason: string | null;
  offerId: string | null;
  taxablePaise: number;
  gstPaise: number;
  lineTotalPaise: number;
};

export type AppliedOffer = { id: string; name: string; discountPaise: number };

const refuse = (reason: string, extra?: Record<string, unknown>): never => {
  throw pharmacyError(409, PharmacyErrorCode.CONFLICT, { reason, ...(extra ?? {}) });
};

/**
 * Discounts of one bill, in this order: ONE offer (the coupon the customer showed, else the best automatic offer),
 * then the ad-hoc discounts the pharmacist typed (each with its reason). A line never gives back more than it cost.
 * GST is worked out again on every line afterwards (after the discount, or on the full price: a setting).
 * Offers need pharmacy.offers.apply; ad-hoc discounts need pharmacy.sales.discount.
 */
export async function applyDiscounts(args: {
  tx: TenantTx;
  tenantId: string;
  input: SaleInput;
  lines: DiscountLine[];
  customerId: string | null;
  now: Date;
  gstOnDiscountedPrice: boolean;
  allowStacking: boolean;
  canDiscount: boolean;
  canOffer: boolean;
}): Promise<AppliedOffer | null> {
  const { tx, tenantId, input, lines } = args;
  const adhocLines = input.lines.filter((l) => l.discountPaise !== undefined);
  if ((adhocLines.length > 0 || input.billDiscount) && !args.canDiscount)
    refuse('DISCOUNT_NOT_ALLOWED');
  if (input.couponCode && !args.canOffer) refuse('OFFER_RIGHT_MISSING');

  // ---- one offer
  let applied: AppliedOffer | null = null;
  const grossTotal = lines.reduce((n, l) => n + l.amountPaise, 0);
  const offers = await tx.pharmacyOffer.findMany({
    where: {
      tenantId,
      active: true,
      validFrom: { lte: args.now },
      validTo: { gt: args.now },
      ...(args.canOffer
        ? {
            OR: [{ mode: 'AUTO' }, ...(input.couponCode ? [{ couponCode: input.couponCode }] : [])],
          }
        : { id: '-' }),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  if (input.couponCode && !offers.some((o) => o.couponCode === input.couponCode))
    refuse('COUPON_INVALID');
  const targets = await tx.pharmacyOfferTarget.findMany({
    where: { tenantId, offerId: { in: offers.map((o) => o.id) } },
  });
  const candidates: Array<{ offer: (typeof offers)[number]; share: number[]; total: number }> = [];
  for (const offer of offers) {
    const mine = targets.filter((t) => t.offerId === offer.id);
    const eligible = lines.map(
      (l) =>
        offer.appliesTo === 'ALL' ||
        (offer.appliesTo === 'ITEMS' && mine.some((t) => t.medicineId === l.medicine.id)) ||
        (offer.appliesTo === 'CATEGORIES' &&
          mine.some(
            (t) =>
              t.category !== null &&
              l.medicine.form !== null &&
              t.category.toLowerCase() === l.medicine.form.toLowerCase(),
          )),
    );
    const eligibleGross = lines.reduce((n, l, i) => n + (eligible[i] ? l.amountPaise : 0), 0);
    const isCoupon = offer.couponCode !== null && offer.couponCode === input.couponCode;
    const skip = (reason: string) => (isCoupon ? refuse(reason) : undefined);
    if (eligibleGross === 0) {
      skip('COUPON_NOT_APPLICABLE');
      continue;
    }
    if (offer.minBillPaise !== null && grossTotal < offer.minBillPaise) {
      skip('COUPON_MIN_BILL');
      continue;
    }
    // the limits are counted under a lock on the offer, so two bills cannot both take the last use
    await tx.$queryRaw`SELECT id FROM pharmacy_offers WHERE tenant_id = ${tenantId} AND id = ${offer.id} FOR UPDATE`;
    if (
      offer.maxUses !== null &&
      (await tx.pharmacyOfferRedemption.count({ where: { tenantId, offerId: offer.id } })) >=
        offer.maxUses
    ) {
      skip('COUPON_USED_UP');
      continue;
    }
    if (offer.maxPerCustomer !== null) {
      const used = args.customerId
        ? await tx.pharmacyOfferRedemption.count({
            where: { tenantId, offerId: offer.id, customerId: args.customerId },
          })
        : offer.maxPerCustomer;
      if (used >= offer.maxPerCustomer) {
        skip(args.customerId ? 'COUPON_USED_UP_FOR_CUSTOMER' : 'COUPON_NEEDS_CUSTOMER');
        continue;
      }
    }
    const caps = lines.map((l, i) => (eligible[i] ? l.amountPaise : 0));
    const share =
      offer.kind === 'PERCENT'
        ? caps.map((c) => divRound(c * offer.value, 10_000))
        : spreadAmount(Math.min(offer.value, eligibleGross), caps);
    candidates.push({ offer, share, total: share.reduce((n, x) => n + x, 0) });
  }
  const chosen = input.couponCode
    ? candidates.find((c) => c.offer.couponCode === input.couponCode)
    : [...candidates].sort((a, b) => b.total - a.total)[0];
  if (chosen && chosen.total > 0) {
    lines.forEach((l, i) => {
      if (chosen.share[i]! > 0) {
        l.discountPaise += chosen.share[i]!;
        l.offerId = chosen.offer.id;
      }
    });
    applied = { id: chosen.offer.id, name: chosen.offer.name, discountPaise: chosen.total };
  }

  // ---- ad-hoc discounts
  const hasAdhoc = adhocLines.length > 0 || input.billDiscount !== null;
  if (hasAdhoc && applied && !args.allowStacking) refuse('OFFER_STACKING_NOT_ALLOWED');
  for (const raw of adhocLines) {
    const parts = lines.filter((x) => x.inputIndex === input.lines.indexOf(raw));
    const room = parts.map((p) => p.amountPaise - p.discountPaise);
    if (raw.discountPaise! > room.reduce((n, x) => n + x, 0))
      invalid(`lines.${parts[0]!.inputIndex}.discountPaise`, 'DISCOUNT_TOO_LARGE');
    const give = spreadAmount(raw.discountPaise!, room);
    parts.forEach((p, i) => {
      p.discountPaise += give[i]!;
      p.discountReason = raw.discountReason!;
    });
  }
  if (input.billDiscount) {
    const room = lines.map((l) => l.amountPaise - l.discountPaise);
    if (input.billDiscount.amountPaise > room.reduce((n, x) => n + x, 0))
      invalid('billDiscount.amountPaise', 'DISCOUNT_TOO_LARGE');
    const give = spreadAmount(input.billDiscount.amountPaise, room);
    lines.forEach((l, i) => {
      if (give[i]! > 0) {
        l.discountPaise += give[i]!;
        l.discountReason = input.billDiscount!.reason;
      }
    });
  }

  // ---- GST again on every line
  for (const l of lines) {
    const g = splitGst(
      l.amountPaise,
      l.discountPaise,
      l.medicine.gstRateBp,
      args.gstOnDiscountedPrice,
    );
    if (g.taxable < 0 || g.gst < 0) invalid('discount', 'DISCOUNT_TOO_LARGE');
    l.taxablePaise = g.taxable;
    l.gstPaise = g.gst;
    l.lineTotalPaise = g.total;
  }
  return applied;
}
