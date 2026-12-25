import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import type { Prisma } from '../../generated/prisma';
import { AccessService } from '../access/access.service';
import { ActivityService } from '../activity/activity.service';
import { localDate } from '../opd-prices/local-date';
import type { IpdActor } from './ipd-actor';
import { BED_INCLUDE, bedView } from './ipd-bed-view';
import {
  asDate,
  chargesOf,
  hospitalZone,
  liveCharges,
  lockAdmission,
  readAdmission,
  reversalOf,
} from './ipd-bring-up-to-date';
import {
  DOCTOR_NAMES,
  doctorKey,
  doctorNameOf,
  findDoctor,
  linkedVisiting,
  visitingSigners,
} from './ipd-doctors';
import { conflict, invalid, notFound } from './ipd-errors';
import { parseReversal } from './ipd-money.rules';
import { assertDiscountsCovered, assertOpen, auditAdmission, moneyWrite } from './ipd-money.shared';
import { OVER_STATUSES } from './ipd-occupancy';
import { priceBook } from './ipd-tally-prices';
import { parseFeeChange, parseSigning, parseTallyEntry } from './ipd-tally.rules';
import { IPD_AUDIT, IPD_LIMITS, IPD_MODULE, IPD_PERMISSIONS, TALLY_ITEM_KINDS } from './ipd.config';

/** The most entries the doctor's list shows. */
const UNSIGNED_SHOWN = 500;

const INCLUDE = {
  ...DOCTOR_NAMES,
  chargeItem: { select: { name: true } },
  author: { select: { displayName: true } },
  signatures: { include: { signer: { select: { displayName: true } } } },
} satisfies Prisma.IpdTallyEntryInclude;

type Entry = Prisma.IpdTallyEntryGetPayload<{ include: typeof INCLUDE }>;

const dayOf = (date: Date) => date.toISOString().slice(0, 10);
/** The price in force now of prices oldest first; 0 when none has started. */
const priceNow = (prices: readonly { amountPaise: number; effectiveFrom: Date }[], now: Date) =>
  prices.filter((p) => p.effectiveFrom <= now).at(-1)?.amountPaise ?? 0;
/** The reversal of each entry that has one, by the entry it takes back. */
const reversalsOf = <T extends { id: string; reversesId: string | null }>(rows: readonly T[]) =>
  new Map(rows.filter((r) => r.reversesId).map((r) => [r.reversesId!, r]));

/**
 * The billing tally: visits and procedures written by a nurse or doctor, signed by the doctor of each, and only
 * then charged. A wrong entry is taken back by a reversal entry, which is signed again if the entry was: by the
 * doctor, or, when the doctor cannot, by an Admin who gives their own reason.
 */
@Injectable()
export class IpdTallyService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    private readonly activity: ActivityService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Who the caller is as a doctor: an outside doctor when their login is linked to one (then nothing else),
   * else their own staff doctor profile.
   */
  private async ownDoctor(tx: TenantTx, actor: IpdActor) {
    const linked = await linkedVisiting(tx, actor);
    if (linked) return { ...linked, visiting: true };
    const staff = await tx.doctorProfile.findFirst({
      where: { tenantId: actor.tenantId, userId: actor.userId, active: true },
      select: { id: true },
    });
    return staff ? { id: staff.id, visiting: false, active: true } : null;
  }

  /** An outside doctor reads only the files where he is the consultant or has a line. Else: not found. */
  private async needOwnPatient(tx: TenantTx, actor: IpdActor, admissionId: string, id: string) {
    const found = await tx.ipdAdmission.findFirst({
      where: {
        id: admissionId,
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        OR: [{ visitingConsultantId: id }, { tallyEntries: { some: { visitingDoctorId: id } } }],
      },
      select: { id: true },
    });
    if (!found) notFound();
  }

  private seesMoney(actor: IpdActor) {
    return this.access.can(IPD_PERMISSIONS.chargesRead, actor.branchId, IPD_MODULE);
  }

  /** May take a signed charge back without its doctor. */
  private approves(actor: IpdActor) {
    return this.access.can(IPD_PERMISSIONS.discountsApprove, actor.branchId, IPD_MODULE);
  }

  /**
   * How far the caller can take an entry of their own back by themselves: they must be able to sign, and the
   * take back must be written already or be theirs to write.
   */
  private async ownWay(actor: IpdActor) {
    const [signs, writes] = await Promise.all([
      this.access.can(IPD_PERMISSIONS.tallySign, actor.branchId, IPD_MODULE),
      this.access.can(IPD_PERMISSIONS.tallyWrite, actor.branchId, IPD_MODULE),
    ]);
    return (written: boolean) => signs && (writes || written);
  }

  /** What a tally entry can be besides a visit: the priced procedures. Tests and scans are ordered instead. */
  async procedures(actor: IpdActor) {
    const money = await this.seesMoney(actor);
    const now = this.clock.now();
    return this.tenantDb.withTenant(async (tx) => {
      const rows = await tx.chargeItem.findMany({
        where: {
          tenantId: actor.tenantId,
          kind: { in: TALLY_ITEM_KINDS },
          active: true,
        },
        include: { prices: { orderBy: [{ effectiveFrom: 'asc' }, { createdAt: 'asc' }] } },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      return {
        // the price in force now; an item that is free now cannot be charged
        items: rows.flatMap((r) => {
          const price = priceNow(r.prices, now);
          if (price <= 0) return [];
          const item = { id: r.id, name: r.name, group: 'PROCEDURE' as const };
          return [money ? { ...item, pricePaise: price } : item];
        }),
      };
    });
  }

  /** The tally of an admission, with what the caller may sign. Amounts only with ipd.charges.read. */
  async view(actor: IpdActor, id: string) {
    const [money, approves, canAlone, visitingOnly] = await Promise.all([
      this.seesMoney(actor),
      this.approves(actor),
      this.ownWay(actor),
      this.access.isVisitingOnly(),
    ]);
    const now = this.clock.now();
    return this.tenantDb.withTenant(async (tx) => {
      const own = await this.ownDoctor(tx, actor);
      // an outside doctor's login: his own patients and lines, and never an amount
      const outsideId = own?.visiting ? own.id : null;
      // never linked, unlinked or switched off: a visiting login reads no file
      if (visitingOnly && !(own?.visiting && own.active)) notFound();
      if (outsideId) await this.needOwnPatient(tx, actor, id, outsideId);
      const seen = money && !outsideId;
      const admission = await readAdmission(tx, actor, id);
      this.activity.label(admission.ipNumber);
      const zone = await hospitalZone(tx, actor.tenantId);
      const [entries, charges] = await Promise.all([
        tx.ipdTallyEntry.findMany({
          where: {
            tenantId: actor.tenantId,
            admissionId: id,
            ...(outsideId ? { visitingDoctorId: outsideId } : {}),
          },
          include: INCLUDE,
          orderBy: [{ tallyDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        }),
        seen ? chargesOf(tx, actor.tenantId, id) : Promise.resolve([]),
      ]);
      const outside = [...new Set(entries.flatMap((e) => e.visitingDoctorId ?? []))];
      const signers = await visitingSigners(tx, actor, outside);
      // why an amount was changed is for who may see amounts: a reason is free text
      const changes =
        seen && outside.length > 0
          ? await tx.ipdVisitFeeOverride.findMany({
              where: { tenantId: actor.tenantId, admissionId: id },
              include: { author: { select: { displayName: true } } },
              orderBy: { number: 'asc' },
            })
          : [];
      const changed = new Map(changes.map((c) => [c.tallyEntryId, c]));
      const open = !(OVER_STATUSES as readonly string[]).includes(admission.status);
      const taken = reversalsOf(entries);
      const signed = new Set(entries.filter((e) => e.signatures.length > 0).map((e) => e.id));
      // the highest revision is the one that stands (or, taken off, the last one that did)
      const charged = new Map(
        charges
          .filter((c) => c.entryType === 'CHARGE' && c.tallyEntryId)
          .sort((a, b) => a.revision - b.revision)
          .map((c) => [c.tallyEntryId!, c.amountPaise]),
      );
      const price = seen ? await priceBook(tx, actor, entries, zone, now) : null;
      return {
        open,
        admittedOn: localDate(admission.correctedAdmittedAt ?? admission.admittedAt, zone),
        today: localDate(now, zone),
        entries: entries.map((e) => {
          const signature = e.signatures[0];
          const reversal = taken.get(e.id);
          const mine = own !== null && doctorKey(e) === own.id;
          const change = changed.get(e.id);
          const cannotSign = e.visitingDoctorId !== null && !signers.has(e.visitingDoctorId);
          // a signed entry's amount is what was charged; an unsigned one is what signing would charge
          const amount = e.reversesId
            ? undefined
            : signature
              ? charged.get(e.id)
              : reversal || !price
                ? undefined
                : price(e) * e.quantity || null;
          return {
            id: e.id,
            date: dayOf(e.tallyDate),
            kind: e.kind,
            itemName: e.chargeItem?.name ?? null,
            quantity: e.quantity,
            doctorId: doctorKey(e),
            doctorName: doctorNameOf(e),
            // an outside doctor with no working login: the line waits and stays off the bill
            ...(cannotSign && !signature ? { cannotSign: true } : {}),
            ...(change
              ? {
                  feeChange: {
                    fromPaise: change.previousPricePaise * e.quantity,
                    toPaise: change.pricePaise * e.quantity,
                    by: change.author.displayName,
                    at: change.createdAt,
                    reason: change.reason,
                  },
                }
              : {}),
            ...(seen &&
            approves &&
            open &&
            e.visitingDoctorId &&
            e.kind === 'VISIT' &&
            !e.reversesId &&
            !reversal
              ? { canChangeFee: true }
              : {}),
            enteredBy: e.author.displayName,
            enteredAt: e.createdAt,
            reversesId: e.reversesId,
            reason: e.reason,
            reversedById: reversal?.id ?? null,
            signed: signature
              ? {
                  by: signature.signer.displayName,
                  at: signature.signedAt,
                  ...(signature.byAdmin ? { byAdmin: true, reason: signature.reason } : {}),
                }
              : null,
            mine,
            canSign:
              open &&
              mine &&
              !signature &&
              !(outsideId && cannotSign) &&
              (e.reversesId ? signed.has(e.reversesId) : !reversal),
            // a charged entry whose take back no one has signed yet, whether or not it was written; not
            // for the doctor of the entry when they can do it themselves
            canTakeBack:
              approves &&
              !outsideId &&
              !(mine && canAlone(Boolean(reversal))) &&
              open &&
              !e.reversesId &&
              Boolean(signature) &&
              !(reversal && reversal.signatures.length > 0),
            ...(seen && amount !== undefined ? { amountPaise: amount } : {}),
          };
        }),
      };
    });
  }

  async add(actor: IpdActor, admissionId: string, body: unknown) {
    const now = this.clock.now();
    const input = parseTallyEntry(body);
    return moneyWrite(this.tenantDb, async (tx) => {
      const admission = await lockAdmission(tx, actor, admissionId, now);
      this.activity.label(admission.ipNumber);
      const again = await tx.ipdTallyEntry.findFirst({
        where: { tenantId: actor.tenantId, idempotencyKey: input.idempotencyKey },
      });
      if (again) {
        const same =
          again.admissionId === admissionId &&
          again.reversesId === null &&
          dayOf(again.tallyDate) === input.date &&
          again.kind === input.kind &&
          doctorKey(again) === input.doctorId &&
          again.quantity === input.quantity &&
          again.chargeItemId === input.chargeItemId;
        return same ? { id: again.id } : conflict('REQUEST_KEY_REUSED');
      }
      assertOpen(admission);
      const zone = await hospitalZone(tx, actor.tenantId);
      if (input.date > localDate(now, zone)) return invalid('date', 'DATE_IN_FUTURE');
      const admitted = localDate(admission.correctedAdmittedAt ?? admission.admittedAt, zone);
      if (input.date < admitted) return invalid('date', 'BEFORE_ADMISSION');
      const doctor = await findDoctor(tx, actor, input.doctorId);
      if (!doctor) return invalid('doctorId', 'DOCTOR_NOT_HERE');
      if (input.chargeItemId) {
        const item = await tx.chargeItem.findFirst({
          where: {
            id: input.chargeItemId,
            tenantId: actor.tenantId,
            kind: { in: TALLY_ITEM_KINDS },
            active: true,
          },
          include: { prices: { orderBy: [{ effectiveFrom: 'asc' }, { createdAt: 'asc' }] } },
        });
        // an item that is free now cannot be charged
        if (!item || priceNow(item.prices, now) <= 0) {
          return invalid('chargeItemId', 'PROCEDURE_UNKNOWN');
        }
      }
      const row = await tx.ipdTallyEntry.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          admissionId,
          tallyDate: asDate(input.date),
          kind: input.kind,
          ...doctor,
          quantity: input.quantity,
          chargeItemId: input.chargeItemId,
          idempotencyKey: input.idempotencyKey,
          createdBy: actor.userId,
          createdAt: now,
        },
      });
      await auditAdmission(tx, actor, IPD_AUDIT.tallyCreate, admission);
      return { id: row.id };
    });
  }

  /** Take an entry back with a reason. An unsigned one is withdrawn; a signed one waits for a signature. */
  async reverse(actor: IpdActor, entryId: string, body: unknown) {
    const now = this.clock.now();
    const input = parseReversal(body);
    return moneyWrite(this.tenantDb, async (tx) => {
      const found = await tx.ipdTallyEntry.findFirst({
        where: { id: entryId, tenantId: actor.tenantId, branchId: actor.branchId },
      });
      if (!found) return notFound();
      const admission = await lockAdmission(tx, actor, found.admissionId, now);
      this.activity.label(admission.ipNumber);
      const done = await tx.ipdTallyEntry.findFirst({
        where: { tenantId: actor.tenantId, reversesId: entryId },
      });
      if (done) {
        if (done.idempotencyKey !== input.idempotencyKey) return conflict('ALREADY_REVERSED');
        return done.reason === input.reason ? { id: done.id } : conflict('REQUEST_KEY_REUSED');
      }
      if (found.reversesId) return conflict('NOT_REVERSIBLE');
      assertOpen(admission);
      const row = await tx.ipdTallyEntry.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          admissionId: found.admissionId,
          tallyDate: found.tallyDate,
          kind: found.kind,
          doctorProfileId: found.doctorProfileId,
          visitingDoctorId: found.visitingDoctorId,
          quantity: found.quantity,
          chargeItemId: found.chargeItemId,
          reversesId: found.id,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
          createdBy: actor.userId,
          createdAt: now,
        },
      });
      await auditAdmission(tx, actor, IPD_AUDIT.tallyReverse, admission);
      return { id: row.id };
    });
  }

  /**
   * An Admin takes a signed entry back when its doctor cannot: the charge comes off now. The take back is its
   * own entry (the one already written, or a new one); the Admin signs it in the doctor's place with their own
   * reason, and the signature is marked so.
   */
  async takeBackWithoutDoctor(actor: IpdActor, entryId: string, body: unknown) {
    const now = this.clock.now();
    const input = parseReversal(body);
    const canAlone = await this.ownWay(actor);
    return moneyWrite(this.tenantDb, async (tx) => {
      const scope = { tenantId: actor.tenantId, branchId: actor.branchId };
      const found = await tx.ipdTallyEntry.findFirst({ where: { id: entryId, ...scope } });
      if (!found) return notFound();
      const admission = await lockAdmission(tx, actor, found.admissionId, now);
      this.activity.label(admission.ipNumber);
      if (found.reversesId) return conflict('NOT_REVERSIBLE');
      // read under the lock: a doctor's signature may have come first
      const [signature, written] = await Promise.all([
        tx.ipdTallySignature.findFirst({
          where: { tenantId: actor.tenantId, tallyEntryId: entryId },
          select: { id: true },
        }),
        tx.ipdTallyEntry.findFirst({
          where: { tenantId: actor.tenantId, reversesId: entryId },
          include: { signatures: true },
        }),
      ]);
      const done = written?.signatures[0];
      if (written && done) {
        if (!done.byAdmin || done.idempotencyKey !== input.idempotencyKey) {
          return conflict('ALREADY_REVERSED');
        }
        return done.reason === input.reason && done.signedBy === actor.userId
          ? { id: written.id }
          : conflict('REQUEST_KEY_REUSED');
      }
      // an entry no one has signed is not on the bill: it is withdrawn like any other
      if (!signature) return conflict('NOT_SIGNED');
      // not for the doctor of the entry when they can take it back and sign it themselves
      if (
        canAlone(written !== null) &&
        (await this.ownDoctor(tx, actor))?.id === doctorKey(found)
      ) {
        return conflict('OWN_ENTRY');
      }
      assertOpen(admission);
      await assertDiscountsCovered(tx, actor.tenantId, found.admissionId);
      const reversal =
        written ??
        (await tx.ipdTallyEntry.create({
          data: {
            ...scope,
            admissionId: found.admissionId,
            tallyDate: found.tallyDate,
            kind: found.kind,
            doctorProfileId: found.doctorProfileId,
            visitingDoctorId: found.visitingDoctorId,
            quantity: found.quantity,
            chargeItemId: found.chargeItemId,
            reversesId: found.id,
            reason: input.reason,
            idempotencyKey: input.idempotencyKey,
            createdBy: actor.userId,
            createdAt: now,
          },
        }));
      await tx.ipdTallySignature.create({
        data: {
          ...scope,
          admissionId: found.admissionId,
          tallyEntryId: reversal.id,
          signedBy: actor.userId,
          byAdmin: true,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
        },
      });
      // the charge taken off carries the reason of the person who took it off
      await this.takeBack(tx, actor, { ...reversal, reason: input.reason }, now);
      await assertDiscountsCovered(tx, actor.tenantId, found.admissionId);
      await auditAdmission(tx, actor, IPD_AUDIT.tallyAdminReverse, admission);
      return { id: reversal.id };
    });
  }

  /**
   * Sign the listed entries and charge them, all or none. Only the caller's own (they are the doctor of each);
   * an entry already signed is left as it is, so signing twice does nothing more.
   */
  async sign(actor: IpdActor, body: unknown) {
    const now = this.clock.now();
    const { entryIds } = parseSigning(body);
    return moneyWrite(this.tenantDb, async (tx) => {
      const own = await this.ownDoctor(tx, actor);
      if (!own) return conflict('NO_DOCTOR_PROFILE');
      // checked at every signature: the login still holds only the visiting role, in this branch
      if (own.visiting && !(await visitingSigners(tx, actor, [own.id])).has(own.id)) {
        return conflict('CANNOT_SIGN');
      }
      const scope = { tenantId: actor.tenantId, branchId: actor.branchId };
      const found = await tx.ipdTallyEntry.findMany({
        where: {
          ...scope,
          id: { in: entryIds },
          // an outside doctor learns nothing of another's lines: they are not found
          ...(own.visiting ? { visitingDoctorId: own.id } : {}),
        },
        select: { id: true, admissionId: true, doctorProfileId: true, visitingDoctorId: true },
      });
      if (found.length !== entryIds.length) return notFound();
      if (found.some((e) => doctorKey(e) !== own.id)) return conflict('NOT_YOUR_ENTRY');
      // locked in one order, so two signings never wait for each other in a circle
      const admissionIds = [...new Set(found.map((e) => e.admissionId))].sort();
      for (const admissionId of admissionIds) {
        await lockAdmission(tx, actor, admissionId, now);
      }
      // read again under the locks: a signature or a reversal may have come first
      const entries = await tx.ipdTallyEntry.findMany({
        where: { ...scope, id: { in: entryIds } },
        include: INCLUDE,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const linked = await tx.ipdTallyEntry.findMany({
        where: {
          tenantId: actor.tenantId,
          OR: [
            { reversesId: { in: entryIds } },
            { id: { in: entries.flatMap((e) => (e.reversesId ? [e.reversesId] : [])) } },
          ],
        },
        include: INCLUDE,
      });
      const withdrawn = new Set(linked.flatMap((e) => (e.reversesId ? [e.reversesId] : [])));
      const signed = new Set(
        [...entries, ...linked].filter((e) => e.signatures.length > 0).map((e) => e.id),
      );
      const zone = await hospitalZone(tx, actor.tenantId);
      const price = await priceBook(tx, actor, entries, zone, now);
      let count = 0;
      for (const admissionId of admissionIds) {
        const todo = entries.filter((e) => e.admissionId === admissionId && !signed.has(e.id));
        const admission = await readAdmission(tx, actor, admissionId);
        // the log names the admission when there is only one
        if (admissionIds.length === 1) this.activity.label(admission.ipNumber);
        if (todo.length === 0) continue;
        assertOpen(admission);
        await assertDiscountsCovered(tx, actor.tenantId, admissionId);
        // new charges first, then what is taken off: only the result must cover the discounts
        todo.sort((a, b) => Number(a.reversesId !== null) - Number(b.reversesId !== null));
        for (const e of todo) {
          if (e.reversesId) {
            if (!signed.has(e.reversesId)) return conflict('NOTHING_TO_SIGN');
          } else if (withdrawn.has(e.id)) {
            return conflict('ENTRY_WITHDRAWN');
          }
          await tx.ipdTallySignature.create({
            data: { ...scope, admissionId, tallyEntryId: e.id, signedBy: actor.userId },
          });
          signed.add(e.id);
          if (e.reversesId) await this.takeBack(tx, actor, e, now);
          else await this.charge(tx, actor, e, price(e), now);
        }
        await assertDiscountsCovered(tx, actor.tenantId, admissionId);
        count += todo.length;
        await auditAdmission(tx, actor, IPD_AUDIT.tallySign, admission, { entries: todo.length });
      }
      return { signed: count };
    });
  }

  private async charge(
    tx: TenantTx,
    actor: IpdActor,
    entry: Entry,
    unitPricePaise: number,
    now: Date,
  ): Promise<void> {
    if (unitPricePaise <= 0) {
      conflict(entry.kind === 'VISIT' ? 'NO_VISIT_FEE' : 'NO_PROCEDURE_PRICE');
    }
    const amountPaise = entry.quantity * unitPricePaise;
    if (amountPaise > IPD_LIMITS.amountMax) invalid('quantity', 'OUT_OF_RANGE');
    await tx.ipdCharge.create({
      data: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        admissionId: entry.admissionId,
        entryType: 'CHARGE',
        kind: entry.kind === 'VISIT' ? 'CONSULTANT_VISIT' : 'PROCEDURE',
        source: 'TALLY',
        chargeDate: entry.tallyDate,
        quantity: entry.quantity,
        unitPricePaise,
        amountPaise,
        // the screens add the words "Consultant visit"
        descriptionSnapshot: entry.chargeItem?.name ?? doctorNameOf(entry),
        tallyEntryId: entry.id,
        // a client key never holds '#'
        idempotencyKey: `tally#${entry.id}`,
        createdBy: actor.userId,
        createdAt: now,
      },
    });
  }

  /** A signed reversal takes its entry's charge off. */
  private async takeBack(
    tx: TenantTx,
    actor: IpdActor,
    reversal: Pick<Entry, 'id' | 'admissionId' | 'reversesId' | 'reason'>,
    now: Date,
  ) {
    const charges = await chargesOf(tx, actor.tenantId, reversal.admissionId);
    const charge = liveCharges(charges).find((c) => c.tallyEntryId === reversal.reversesId);
    if (!charge) return conflict('NOTHING_TO_SIGN');
    await tx.ipdCharge.create({
      data: {
        ...reversalOf(charge, actor, now),
        reason: reversal.reason,
        idempotencyKey: `tally#${reversal.id}`,
      },
    });
  }

  /**
   * A different amount for one visit of an outside doctor. Before signing it is only recorded: the signature
   * posts it. After signing, in the same transaction, the live charge is reversed and a new one posted.
   * Nothing is edited or deleted.
   */
  async changeFee(actor: IpdActor, entryId: string, body: unknown) {
    const now = this.clock.now();
    const input = parseFeeChange(body);
    return moneyWrite(this.tenantDb, async (tx) => {
      const scope = { tenantId: actor.tenantId, branchId: actor.branchId };
      const found = await tx.ipdTallyEntry.findFirst({
        where: { id: entryId, ...scope },
        include: INCLUDE,
      });
      if (!found) return notFound();
      const admission = await lockAdmission(tx, actor, found.admissionId, now);
      this.activity.label(admission.ipNumber);
      const again = await tx.ipdVisitFeeOverride.findFirst({
        where: { tenantId: actor.tenantId, idempotencyKey: input.idempotencyKey },
      });
      if (again) {
        const same =
          again.tallyEntryId === entryId &&
          again.pricePaise === input.pricePaise &&
          again.previousPricePaise === input.previousPricePaise &&
          again.reason === input.reason;
        return same ? { id: again.id } : conflict('REQUEST_KEY_REUSED');
      }
      if (found.kind !== 'VISIT' || found.reversesId) return conflict('NOT_A_VISIT');
      if (!found.visitingDoctorId) return conflict('STAFF_VISIT');
      assertOpen(admission);
      // read under the lock: a take back or a signature may have come first
      const [takenBack, changes, charges] = await Promise.all([
        tx.ipdTallyEntry.findFirst({
          where: { tenantId: actor.tenantId, reversesId: entryId },
          select: { id: true },
        }),
        tx.ipdVisitFeeOverride.count({
          where: { tenantId: actor.tenantId, tallyEntryId: entryId },
        }),
        chargesOf(tx, actor.tenantId, found.admissionId),
      ]);
      if (takenBack) return conflict('ENTRY_WITHDRAWN');
      await assertDiscountsCovered(tx, actor.tenantId, found.admissionId);
      const live = liveCharges(charges).find((c) => c.tallyEntryId === entryId);
      const zone = await hospitalZone(tx, actor.tenantId);
      const previous =
        live?.unitPricePaise ?? (await priceBook(tx, actor, [found], zone, now))(found);
      // another change, a new fee or a signature since the window was opened
      if (input.previousPricePaise !== previous) return conflict('AMOUNT_CHANGED');
      if (input.pricePaise === previous) return invalid('pricePaise', 'NOTHING_TO_CHANGE');
      const amountPaise = input.pricePaise * found.quantity;
      if (amountPaise > IPD_LIMITS.amountMax) return invalid('pricePaise', 'OUT_OF_RANGE');
      const override = await tx.ipdVisitFeeOverride.create({
        data: {
          ...scope,
          admissionId: found.admissionId,
          tallyEntryId: entryId,
          number: changes + 1,
          previousPricePaise: previous,
          pricePaise: input.pricePaise,
          reason: input.reason,
          replacesChargeId: live?.id ?? null,
          idempotencyKey: input.idempotencyKey,
          createdBy: actor.userId,
          createdAt: now,
        },
      });
      if (live) {
        // a client key never holds '#'
        await tx.ipdCharge.create({
          data: {
            ...reversalOf(live, actor, now),
            reason: input.reason,
            idempotencyKey: `fee#${override.id}`,
          },
        });
        const revision = live.revision + 1;
        await tx.ipdCharge.create({
          data: {
            ...scope,
            admissionId: found.admissionId,
            entryType: 'CHARGE',
            kind: live.kind,
            source: live.source,
            chargeDate: live.chargeDate,
            quantity: live.quantity,
            unitPricePaise: input.pricePaise,
            amountPaise,
            descriptionSnapshot: live.descriptionSnapshot,
            tallyEntryId: entryId,
            revision,
            idempotencyKey: `tally#${entryId}#${revision}`,
            createdBy: actor.userId,
            createdAt: now,
          },
        });
      }
      // a lower amount may not leave the discounts above the charges
      await assertDiscountsCovered(tx, actor.tenantId, found.admissionId);
      await auditAdmission(tx, actor, IPD_AUDIT.visitFeeChange, admission);
      return { id: override.id };
    });
  }

  /** The patients in this branch of an outside doctor's login: where he is consultant or has a line. */
  async patients(actor: IpdActor) {
    return this.tenantDb.withTenant(async (tx) => {
      const linked = await linkedVisiting(tx, actor);
      if (!linked?.active) return { items: [] };
      const { id } = linked;
      const rows = await tx.ipdAdmission.findMany({
        where: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          status: { notIn: [...OVER_STATUSES] },
          OR: [{ visitingConsultantId: id }, { tallyEntries: { some: { visitingDoctorId: id } } }],
        },
        include: {
          patient: { select: { name: true } },
          assignments: { where: { toAt: null }, include: BED_INCLUDE },
        },
        orderBy: [{ effectiveAdmittedAt: 'desc' }, { id: 'desc' }],
        take: UNSIGNED_SHOWN,
      });
      return {
        items: rows.map((r) => ({
          admissionId: r.id,
          ipNumber: r.ipNumber,
          patientName: r.patient.name,
          bed: r.assignments[0] ? bedView(r.assignments[0]) : null,
          consultant: r.visitingConsultantId === id,
        })),
      };
    });
  }

  /** The doctor's own entries waiting for a signature, one row for each patient and day. */
  async unsigned(actor: IpdActor) {
    return this.tenantDb.withTenant(async (tx) => {
      const own = await this.ownDoctor(tx, actor);
      if (!own) return { doctor: false, days: [] };
      if (!own.active) return { doctor: true, days: [] };
      const entries = await tx.ipdTallyEntry.findMany({
        where: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          ...(own.visiting ? { visitingDoctorId: own.id } : { doctorProfileId: own.id }),
          signatures: { none: {} },
          admission: { status: { notIn: [...OVER_STATUSES] } },
          // never a withdrawn pair: they can never be signed and must not fill the list
          OR: [
            { reversesId: null, reversal: { is: null } },
            { reverses: { is: { signatures: { some: {} } } } },
          ],
        },
        include: {
          chargeItem: { select: { name: true } },
          admission: {
            include: {
              patient: { select: { name: true } },
              assignments: { where: { toAt: null }, include: BED_INCLUDE },
            },
          },
        },
        orderBy: [{ tallyDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        // one more than is shown, to say that there are more
        take: UNSIGNED_SHOWN + 1,
      });
      const more = entries.length > UNSIGNED_SHOWN;
      const days = new Map<
        string,
        {
          admissionId: string;
          ipNumber: string;
          patientName: string;
          bed: ReturnType<typeof bedView> | null;
          date: string;
          entries: {
            id: string;
            kind: string;
            itemName: string | null;
            quantity: number;
            reversal: boolean;
            reason: string | null;
          }[];
        }
      >();
      for (const e of entries.slice(0, UNSIGNED_SHOWN)) {
        const date = dayOf(e.tallyDate);
        const key = `${e.admissionId}|${date}`;
        const row = days.get(key) ?? {
          admissionId: e.admissionId,
          ipNumber: e.admission.ipNumber,
          patientName: e.admission.patient.name,
          bed: e.admission.assignments[0] ? bedView(e.admission.assignments[0]) : null,
          date,
          entries: [],
        };
        row.entries.push({
          id: e.id,
          kind: e.kind,
          itemName: e.chargeItem?.name ?? null,
          quantity: e.quantity,
          reversal: e.reversesId !== null,
          reason: e.reason,
        });
        days.set(key, row);
      }
      return { doctor: true, days: [...days.values()], ...(more ? { more: true } : {}) };
    });
  }
}
