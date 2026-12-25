import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { OPD_SETTINGS_DEFAULTS } from '../opd-masters/opd-settings.defaults';
import { zonedParts } from '../patients/uhid.util';
import { localDate, type Actor } from '../opd-visits/opd-visits.service';
import {
  CLINICAL_VISIT_SELECT,
  findClinicalVisit,
  lockVisit,
  ownDoctorId,
  toVisitSummary,
  type ClinicalVisitRow,
  withDoctor,
} from './clinical-visit';
import type {
  AddendumDto,
  AmendConsultationDto,
  PrescriptionItemDto,
  SaveNoteDto,
  SavePrescriptionDto,
} from './dto/clinical.dto';
import { OPD_CLINICAL_AUDIT as AUDIT, OPD_CLINICAL_CONFIG as C } from './opd-clinical.config';
import { clinicalError, ClinicalErrorCode as E } from './opd-clinical.errors';
import { OPD_INVESTIGATIONS_CONFIG as INVESTIGATIONS_C } from '../opd-investigations/opd-investigations.config';
import { opdError, OpdErrorCode } from '../opd-visits/opd-visit.errors';
import { INK_FIELDS, type InkColumn } from './ink/ink.config';
import { InkService, type InkChange, type InkView } from './ink/ink.service';
import { checkInk } from './ink/strokes';

const isoDate = (d: Date): string => d.toISOString().slice(0, 10);
const clean = (s: string | undefined): string | null => {
  const t = s?.trim() ?? '';
  return t === '' ? null : t;
};

const NOTE_INCLUDE = {
  prescriptionItems: { orderBy: { lineNo: 'asc' } },
  addenda: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: { author: { select: { id: true, displayName: true } } },
  },
  versions: {
    orderBy: { versionNo: 'asc' },
    include: { editor: { select: { id: true, displayName: true } } },
  },
} satisfies Prisma.ConsultationInclude;

type NoteRow = Prisma.ConsultationGetPayload<{ include: typeof NOTE_INCLUDE }>;

export type DoctorDetails = {
  name: string;
  printedName: string | null;
  /** What prints: the printed name, or the login name when that is empty. */
  printName: string;
  department: string | null;
  qualifications: string | null;
  speciality: string | null;
  registrationNo: string | null;
  /** The signature or stamp picture: the one the doctor had when the note was completed (or has now, for a draft). */
  signatureImageId: string | null;
  /** true: the copy taken when the note was completed; false: the profile as it is now. */
  fromCompletedCopy: boolean;
};

const textOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/**
 * The doctor details for a prescription. A completed note shows the copy the database took when it
 * was completed, so an old prescription never changes. A draft, and notes completed before the copy
 * existed, show the doctor's profile as it is now.
 */
async function loadDoctorDetails(
  tx: TenantTx,
  actor: Actor,
  doctorProfileId: string,
  note: NoteRow | null,
): Promise<DoctorDetails> {
  const raw = note?.status === 'COMPLETED' ? note.doctorDetails : null;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const copy = raw as Record<string, unknown>;
    const name = textOrNull(copy.name) ?? '';
    const printedName = textOrNull(copy.printedName);
    return {
      name,
      printedName,
      printName: printedName ?? name,
      department: textOrNull(copy.department),
      qualifications: textOrNull(copy.qualifications),
      speciality: textOrNull(copy.speciality),
      registrationNo: textOrNull(copy.registrationNo),
      signatureImageId: textOrNull(copy.signatureImageId),
      fromCompletedCopy: true,
    };
  }
  const profile = await tx.doctorProfile.findFirstOrThrow({
    where: { id: doctorProfileId, tenantId: actor.tenantId },
    select: {
      printedName: true,
      department: true,
      qualifications: true,
      speciality: true,
      registrationNo: true,
      user: { select: { displayName: true } },
    },
  });
  const signature = await tx.storedImage.findFirst({
    where: {
      tenantId: actor.tenantId,
      doctorProfileId,
      purpose: 'DOCTOR_SIGNATURE',
      isCurrent: true,
    },
    select: { id: true },
  });
  return {
    name: profile.user.displayName,
    printedName: profile.printedName,
    printName: profile.printedName ?? profile.user.displayName,
    department: profile.department,
    qualifications: profile.qualifications,
    speciality: profile.speciality,
    registrationNo: profile.registrationNo,
    signatureImageId: signature?.id ?? null,
    fromCompletedCopy: false,
  };
}

/** What a version holds: the whole text of the note and the prescription as they became. */
export type NoteSnapshot = {
  complaints: string | null;
  diagnosis: string | null;
  advice: string | null;
  followUpDate: string | null;
  prescription: Array<{
    lineNo: number;
    medicineId: string | null;
    medicineName: string;
    isUnlisted: boolean;
    dose: string;
    frequency: string;
    duration: string;
    instructions: string | null;
  }>;
};

function snapshotOfOriginal(note: NoteRow): NoteSnapshot {
  return {
    complaints: note.complaints,
    diagnosis: note.diagnosis,
    advice: note.advice,
    followUpDate: note.followUpDate ? isoDate(note.followUpDate) : null,
    prescription: note.prescriptionItems.map((i) => ({
      lineNo: i.lineNo,
      medicineId: i.medicineId,
      medicineName: i.medicineName,
      isUnlisted: i.isUnlisted,
      dose: i.dose,
      frequency: i.frequency,
      duration: i.duration,
      instructions: i.instructions,
    })),
  };
}

/** The note as it is NOW: the latest version when there is one, else the original. */
function effectiveSnapshot(note: NoteRow): NoteSnapshot {
  const latest = note.versions[note.versions.length - 1];
  return latest ? (latest.snapshot as unknown as NoteSnapshot) : snapshotOfOriginal(note);
}

/** The same for a note read with its versions and prescription rows (the all-patients history). */
export function effectiveSnapshotOf(
  note: Pick<
    NoteRow,
    'complaints' | 'diagnosis' | 'advice' | 'followUpDate' | 'prescriptionItems'
  > & {
    versions: Array<{ snapshot: unknown }>;
  },
): NoteSnapshot {
  const latest = note.versions[note.versions.length - 1];
  return latest
    ? (latest.snapshot as NoteSnapshot)
    : snapshotOfOriginal(note as unknown as NoteRow);
}

function toNoteView(
  note: NoteRow | null,
  ink: InkView = {},
  versionInk: Record<string, InkColumn[]> = {},
) {
  if (!note) {
    return { consultation: null, prescription: [], addenda: [], versions: [], ink };
  }
  const now = effectiveSnapshot(note);
  return {
    consultation: {
      id: note.id,
      status: note.status,
      complaints: now.complaints,
      diagnosis: now.diagnosis,
      advice: now.advice,
      followUpDate: now.followUpDate,
      /** true once an Admin has changed the completed note; the original stays in the history. */
      amended: note.versions.length > 0,
      currentVersion: note.versions.length,
      completedAt: note.completedAt ? note.completedAt.toISOString() : null,
      createdAt: note.createdAt.toISOString(),
      updatedAt: note.updatedAt.toISOString(),
    },
    prescription: now.prescription,
    /** Pen writing by note column (symptoms are `complaints`); empty for a typed note. */
    ink,
    versions: note.versions.map((v) => ({
      versionNo: v.versionNo,
      /** Blocks whose pen writing this version replaced (the older writing is kept). */
      inkFields: versionInk[v.id] ?? [],
      reason: v.reason,
      editedBy: { id: v.editor.id, name: v.editor.displayName },
      at: v.createdAt.toISOString(),
    })),
    addenda: note.addenda.map((a) => ({
      id: a.id,
      text: a.addendumText,
      reason: a.reason,
      addedBy: { id: a.author.id, name: a.author.displayName },
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

/**
 * Step 5a-2: the doctor's queue, starting a consultation, the consultation note, the prescription
 * and addenda. A doctor sees and changes only their OWN visits; every note read is audited. The
 * database refuses the rest (completed notes are frozen, a visit completes only with a completed
 * note, ...); this service gives clean errors first. The branch always comes from the token.
 */
@Injectable()
export class ConsultationService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly ink: InkService,
  ) {}

  // ----------------------------------------------------------------------------- medicines

  /**
   * Active medicines of the hospital matching a text (name, code or composition), by name. This
   * feeds the prescription picker; a prescription row copies the NAME from this list on the server.
   */
  async searchMedicines(actor: Actor, q: string, limit: number) {
    const text = q.trim().slice(0, C.medicineSearchMaxLength);
    return this.tenantDb.withTenant(async (tx) => {
      const rows = await tx.medicine.findMany({
        where: {
          tenantId: actor.tenantId,
          active: true,
          ...(text
            ? {
                OR: [
                  { name: { contains: text, mode: 'insensitive' } },
                  { code: { contains: text, mode: 'insensitive' } },
                  { composition: { contains: text, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: Math.min(Math.max(limit, 1), C.medicineSearchMaxLimit),
        select: { id: true, code: true, name: true, composition: true, form: true },
      });
      return { items: rows };
    });
  }

  // ------------------------------------------------------------------------------- queue

  /**
   * The branch's visits that matter on the floor, in two groups:
   *  - every WAITING and IN_CONSULTATION visit, oldest payment first. There is deliberately NO
   *    "today only" filter here: a patient still waiting after midnight must not vanish (each item
   *    carries its own visitDate so the screen can flag older ones);
   *  - the visits COMPLETED today (hospital time zone), latest first, so doctors, nurses and
   *    reception can see who has been attended.
   * A doctor sees only their own; everyone else with the permission (a nurse, reception) sees the
   * whole branch. Names, tokens and status only: no clinical text, no money.
   * Optional `doctorProfileId` narrows the list to one doctor (for everyone except a doctor, who
   * always sees only their own: the filter can never widen it). For the whole branch the answer
   * also lists the doctors that have visits in the queue, so the screen can offer them as a filter.
   */
  async queue(actor: Actor, doctorProfileId?: string, allBranches = false) {
    // Phase 2.2: the combined view of every branch the caller may read the queue of (needs two or more)
    let scopeIds = [actor.branchId];
    if (allBranches) {
      scopeIds = await this.access.permittedBranches('opd.queue.read', 'OPD');
      if (scopeIds.length < 2) {
        throw new ForbiddenException();
      }
    }
    return this.tenantDb.withTenant(async (tx) => {
      const { prefix, today, startOfToday } = await this.dayInfo(tx, actor);
      const own = await ownDoctorId(tx, actor);
      const floor = {
        tenantId: actor.tenantId,
        branchId: { in: scopeIds },
        // a reception scan order is never in the doctor's queue
        visitType: { not: 'SCAN_ORDER' as const },
        OR: [
          { status: { in: ['WAITING', 'IN_CONSULTATION'] as ('WAITING' | 'IN_CONSULTATION')[] } },
          { status: 'COMPLETED' as const, completedAt: { gte: startOfToday } },
        ],
      };
      const wanted = own ?? (doctorProfileId || undefined);
      const rows = (
        await tx.opdVisit.findMany({
          where: { ...floor, ...(wanted ? { doctorProfileId: wanted } : {}) },
          select: CLINICAL_VISIT_SELECT,
          orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }],
        })
      ).flatMap((r) => withDoctor(r) ?? []);
      const open = rows.filter((r) => r.status !== 'COMPLETED');
      const done = rows
        .filter((r) => r.status === 'COMPLETED')
        .sort(
          (a, b) =>
            (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0) ||
            b.id.localeCompare(a.id),
        );
      const ordered = [...open, ...done];
      const branchNames = new Map(
        allBranches
          ? (
              await tx.branch.findMany({
                where: { tenantId: actor.tenantId, id: { in: scopeIds } },
                select: { id: true, name: true },
              })
            ).map((b) => [b.id, b.name])
          : [],
      );
      const withVitals = await tx.visitVitals.findMany({
        where: { tenantId: actor.tenantId, visitId: { in: ordered.map((r) => r.id) } },
        select: { visitId: true },
        distinct: ['visitId'],
      });
      const hasVitals = new Set(withVitals.map((v) => v.visitId));
      // The doctors that have visits in the queue (the unfiltered branch list), for the filter.
      const doctors = own
        ? []
        : (
            await tx.opdVisit.findMany({
              where: floor,
              select: {
                doctorProfileId: true,
                doctor: { select: { user: { select: { displayName: true } } } },
              },
              distinct: ['doctorProfileId'],
            })
          )
            .flatMap((d) =>
              d.doctorProfileId && d.doctor
                ? [{ id: d.doctorProfileId, name: d.doctor.user.displayName }]
                : [],
            )
            .sort((a, b) => a.name.localeCompare(b.name));
      return {
        date: isoDate(today),
        scope: own ? 'OWN' : allBranches ? 'ALL' : 'BRANCH',
        total: ordered.length,
        doctors,
        items: ordered.map((r) => ({
          ...toVisitSummary(r, prefix, today),
          ...(allBranches ? { branchName: branchNames.get(r.branchId) ?? null } : {}),
          vitalsRecorded: hasVitals.has(r.id),
        })),
      };
    });
  }

  // ------------------------------------------------------------------------------- start

  /** WAITING -> IN_CONSULTATION by the assigned doctor. A second click returns the same state. */
  async start(visitId: string, actor: Actor) {
    return this.tenantDb.withTenant(async (tx) => {
      const { visit } = await this.doctorContext(tx, actor, visitId);
      const { prefix, today } = await this.dayInfo(tx, actor);
      if (visit.status === 'IN_CONSULTATION') {
        return { replayed: true, visit: toVisitSummary(visit, prefix, today) };
      }
      if (visit.status !== 'WAITING') {
        throw clinicalError(409, E.VISIT_NOT_WAITING, { status: visit.status });
      }
      const now = this.clock.now();
      const moved = await tx.opdVisit.updateMany({
        where: { id: visit.id, tenantId: actor.tenantId, status: 'WAITING' },
        data: { status: 'IN_CONSULTATION', consultationStartedAt: now },
      });
      if (moved.count !== 1) {
        throw clinicalError(409, E.VISIT_NOT_WAITING);
      }
      await this.audit(tx, actor, AUDIT.visitStarted, 'opd_visit', visit.id, {
        doctorProfileId: visit.doctorProfileId,
      });
      const fresh = await findClinicalVisit(tx, actor, visit.id, visit.doctorProfileId);
      return { replayed: false, visit: toVisitSummary(fresh, prefix, today) };
    });
  }

  // ---------------------------------------------------------------------------- note (draft)

  /** Saves the draft note (replaces the four fields). Allowed only while IN_CONSULTATION. */
  async saveNote(visitId: string, body: SaveNoteDto, actor: Actor) {
    return this.tenantDb.withTenant(async (tx) => {
      const { own, visit } = await this.doctorContext(tx, actor, visitId);
      this.requireInConsultation(visit);
      const fields = {
        complaints: clean(body.complaints),
        diagnosis: clean(body.diagnosis),
        advice: clean(body.advice),
        followUpDate: this.parseFollowUp(body.followUpDate, visit.visitDate),
      };
      const existing = await this.findNote(tx, actor, visit.id);
      if (existing && existing.status === 'COMPLETED') {
        throw clinicalError(409, E.NOTE_ALREADY_COMPLETED);
      }
      const saved = existing
        ? await tx.consultation.update({ where: { id: existing.id }, data: fields })
        : await tx.consultation.create({
            data: {
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              visitId: visit.id,
              doctorProfileId: own,
              ...fields,
            },
          });
      // a block filled by pen keeps its converted text in step with the text the doctor typed or corrected
      await this.ink.followText(tx, actor.tenantId, saved.id, {
        complaints: fields.complaints,
        diagnosis: fields.diagnosis,
        advice: fields.advice,
      });
      // Audit: which fields hold text, never the text itself.
      await this.audit(tx, actor, AUDIT.noteSaved, 'consultation', saved.id, {
        visitId: visit.id,
        fieldsFilled: (['complaints', 'diagnosis', 'advice', 'followUpDate'] as const).filter(
          (f) => fields[f] !== null,
        ),
      });
      return this.noteView(tx, actor, await this.findNote(tx, actor, visit.id));
    });
  }

  /** Replaces the whole prescription of the DRAFT note (an empty list clears it). */
  async savePrescription(visitId: string, body: SavePrescriptionDto, actor: Actor) {
    return this.tenantDb.withTenant(async (tx) => {
      const { own, visit } = await this.doctorContext(tx, actor, visitId);
      this.requireInConsultation(visit);
      const rows = await this.resolvePrescription(tx, actor, body.items);
      let note = await this.findNote(tx, actor, visit.id);
      if (note && note.status === 'COMPLETED') {
        throw clinicalError(409, E.NOTE_ALREADY_COMPLETED);
      }
      if (!note) {
        await tx.consultation.create({
          data: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            visitId: visit.id,
            doctorProfileId: own,
          },
        });
        note = await this.findNote(tx, actor, visit.id);
      }
      const noteId = note!.id;
      await tx.prescriptionItem.deleteMany({
        where: { tenantId: actor.tenantId, consultationId: noteId },
      });
      if (rows.length > 0) {
        await tx.prescriptionItem.createMany({
          data: rows.map((r, index) => ({
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            visitId: visit.id,
            consultationId: noteId,
            lineNo: index + 1,
            ...r,
          })),
        });
      }
      // Audit: counts only (no medicine names).
      await this.audit(tx, actor, AUDIT.prescriptionSaved, 'consultation', noteId, {
        visitId: visit.id,
        itemCount: rows.length,
        unlistedCount: rows.filter((r) => r.isUnlisted).length,
      });
      return this.noteView(tx, actor, await this.findNote(tx, actor, visit.id));
    });
  }

  // ------------------------------------------------------------------------------ complete

  /** Completes the note and the visit together. A second click returns the finished result. */
  async complete(visitId: string, actor: Actor) {
    return this.tenantDb.withTenant(async (tx) => {
      const { visit } = await this.doctorContext(tx, actor, visitId);
      const { prefix, today } = await this.dayInfo(tx, actor);
      const note = await this.findNote(tx, actor, visit.id);
      if (visit.status === 'COMPLETED' && note?.status === 'COMPLETED') {
        return {
          replayed: true,
          visit: toVisitSummary(visit, prefix, today),
          doctorDetails: await loadDoctorDetails(tx, actor, visit.doctorProfileId, note),
          ...(await this.noteView(tx, actor, note)),
        };
      }
      this.requireInConsultation(visit);
      // pen writing counts as written even when its text is still being converted or could not be
      if (
        !note ||
        (clean(note.complaints ?? undefined) === null &&
          clean(note.diagnosis ?? undefined) === null &&
          !(await this.ink.hasPenText(tx, actor.tenantId, note.id)))
      ) {
        throw clinicalError(400, E.NOTE_EMPTY);
      }
      const now = this.clock.now();
      const closedNote = await tx.consultation.updateMany({
        where: { id: note.id, tenantId: actor.tenantId, status: 'DRAFT' },
        data: { status: 'COMPLETED', completedAt: now },
      });
      const closedVisit = await tx.opdVisit.updateMany({
        where: { id: visit.id, tenantId: actor.tenantId, status: 'IN_CONSULTATION' },
        data: { status: 'COMPLETED', completedAt: now },
      });
      if (closedNote.count !== 1 || closedVisit.count !== 1) {
        throw clinicalError(409, E.VISIT_NOT_IN_CONSULTATION);
      }
      await this.audit(tx, actor, AUDIT.visitCompleted, 'opd_visit', visit.id, {
        consultationId: note.id,
        prescriptionItems: note.prescriptionItems.length,
      });
      const fresh = await findClinicalVisit(tx, actor, visit.id, visit.doctorProfileId);
      const closed = await this.findNote(tx, actor, visit.id);
      return {
        replayed: false,
        visit: toVisitSummary(fresh, prefix, today),
        doctorDetails: await loadDoctorDetails(tx, actor, visit.doctorProfileId, closed),
        ...(await this.noteView(tx, actor, closed)),
      };
    });
  }

  // ------------------------------------------------------------------------------ addendum

  /**
   * RETIRED (Step 2.1b): nobody adds an addendum any more, not even the doctor. A completed note is
   * changed by an Admin as a new version (amend). The addenda already written stay as history.
   */
  async addAddendum(_visitId: string, _body: AddendumDto, _actor: Actor): Promise<never> {
    throw clinicalError(409, E.ADDENDUM_RETIRED);
  }

  /**
   * Changes a COMPLETED note as a new version: who, when and a required reason. Only what is sent
   * changes; the version holds the whole text as it became and the original stays untouched (the
   * database refuses to edit or delete a version). Billed tests are never touched. Needs the
   * permission opd.notes.amend (Admin, Super Admin, Indigo Owner), not being the doctor.
   */
  async amend(visitId: string, body: AmendConsultationDto, actor: Actor) {
    const reason = clean(body.reason);
    if (reason === null || reason.length < C.amendReasonMinLength) {
      throw clinicalError(400, E.AMEND_REASON_REQUIRED);
    }
    const inkChanges: InkChange[] = [];
    for (const [urlField, change] of Object.entries(body.ink ?? {}) as Array<
      [keyof typeof INK_FIELDS, { strokes?: unknown; source?: string } | undefined]
    >) {
      if (!change) {
        continue;
      }
      const column = INK_FIELDS[urlField].column;
      if (change.source === 'TYPED') {
        inkChanges.push({ column, source: 'TYPED' });
        continue;
      }
      const checked = checkInk(change.strokes);
      if (!checked.ok) {
        throw clinicalError(
          checked.reason === 'TOO_LARGE' ? 413 : 400,
          checked.reason === 'TOO_LARGE' ? E.INK_TOO_LARGE : E.INK_INVALID,
        );
      }
      inkChanges.push({ column, strokes: checked.doc });
    }
    const toConvert: string[] = [];
    const result = await this.tenantDb.withTenant(
      async (tx) => {
        await lockVisit(tx, actor, visitId, null);
        const visit = await findClinicalVisit(tx, actor, visitId, null);
        const { prefix, today } = await this.dayInfo(tx, actor);
        const note = await this.findNote(tx, actor, visit.id);
        if (!note || note.status !== 'COMPLETED' || visit.status !== 'COMPLETED') {
          throw clinicalError(409, E.AMEND_NEEDS_COMPLETED_NOTE);
        }
        const before = effectiveSnapshot(note);
        const after: NoteSnapshot = {
          complaints: body.complaints === undefined ? before.complaints : clean(body.complaints),
          diagnosis: body.diagnosis === undefined ? before.diagnosis : clean(body.diagnosis),
          advice: body.advice === undefined ? before.advice : clean(body.advice),
          followUpDate:
            body.followUpDate === undefined
              ? before.followUpDate
              : (() => {
                  const parsed = this.parseFollowUp(body.followUpDate, visit.visitDate);
                  return parsed ? isoDate(parsed) : null;
                })(),
          prescription:
            body.prescription === undefined
              ? before.prescription
              : (await this.resolvePrescription(tx, actor, body.prescription)).map((r, index) => ({
                  lineNo: index + 1,
                  ...r,
                })),
        };
        const changed = (
          ['complaints', 'diagnosis', 'advice', 'followUpDate', 'prescription'] as const
        ).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
        // Tests may only be ADDED here: a test that is already ordered (billed or not) is never touched
        const wantedTests = [...new Set(body.addTestIds ?? [])];
        let testsAdded = 0;
        if (wantedTests.length > 0) {
          const existing = await tx.investigationOrder.findMany({
            where: { tenantId: actor.tenantId, visitId: visit.id },
            select: { chargeItemId: true },
          });
          const have = new Set(existing.map((o) => o.chargeItemId));
          // only what is newly added is checked (a test already on the visit may since have been switched off
          // or moved to inpatient procedures)
          const fresh = wantedTests.filter((id) => !have.has(id));
          const add = await tx.chargeItem.findMany({
            where: {
              tenantId: actor.tenantId,
              id: { in: fresh },
              kind: 'INVESTIGATION',
              active: true,
            },
            select: { id: true, code: true, name: true },
          });
          if (add.length !== fresh.length) {
            throw opdError(404, OpdErrorCode.TEST_NOT_FOUND);
          }
          if (existing.length + add.length > INVESTIGATIONS_C.maxTestsPerVisit) {
            throw opdError(400, OpdErrorCode.TOO_MANY_TESTS, {
              max: INVESTIGATIONS_C.maxTestsPerVisit,
            });
          }
          for (const item of add) {
            await tx.investigationOrder.create({
              data: {
                tenantId: actor.tenantId,
                branchId: actor.branchId,
                visitId: visit.id,
                doctorProfileId: visit.doctorProfileId,
                chargeItemId: item.id,
                codeSnapshot: item.code,
                nameSnapshot: item.name,
                orderedBy: actor.userId,
              },
            });
          }
          testsAdded = add.length;
        }
        if (changed.length === 0 && testsAdded === 0 && inkChanges.length === 0) {
          throw clinicalError(409, E.AMEND_NOTHING_CHANGED);
        }
        if (
          after.complaints === null &&
          after.diagnosis === null &&
          !(await this.ink.hasPenText(tx, actor.tenantId, note.id)) &&
          !inkChanges.some((c) => 'strokes' in c && c.column !== 'advice')
        ) {
          throw clinicalError(400, E.NOTE_EMPTY);
        }
        const versionNo = note.versions.length + 1;
        const version = await tx.consultationVersion.create({
          data: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            consultationId: note.id,
            visitId: visit.id,
            versionNo,
            reason,
            snapshot: after as unknown as Prisma.InputJsonValue,
            editedBy: actor.userId,
          },
        });
        // the old pen writing is copied to this version BEFORE the live writing changes (the database insists)
        toConvert.push(
          ...(await this.ink.amend(
            tx,
            actor,
            { id: note.id, visitId: visit.id },
            version.id,
            inkChanges,
          )),
        );
        // Audit: which parts changed and the version number, never the words.
        await this.audit(tx, actor, AUDIT.noteAmended, 'consultation_version', version.id, {
          visitId: visit.id,
          consultationId: note.id,
          versionNo,
          changed: [
            ...changed,
            ...(testsAdded > 0 ? ['testsAdded'] : []),
            ...inkChanges.map((c) => `ink:${c.column}`),
          ],
          testsAdded,
        });
        const fresh = await this.findNote(tx, actor, visit.id);
        return {
          visit: toVisitSummary(visit, prefix, today),
          doctorDetails: await loadDoctorDetails(tx, actor, visit.doctorProfileId, fresh),
          ...(await this.noteView(tx, actor, fresh)),
        };
      },
      { amendAddsTests: (body.addTestIds?.length ?? 0) > 0 },
    );
    for (const inkId of toConvert) {
      await this.ink.enqueue(actor, inkId);
    }
    return result;
  }

  // ---------------------------------------------------------------------------------- read

  /**
   * The note, prescription and addenda of one visit. Only a doctor (own visit) or a nurse (any
   * visit of the active branch) gets here; the permission is checked by the route. EVERY read is
   * audited (who, which visit, when; never the text).
   */
  async getNote(visitId: string, actor: Actor) {
    return this.tenantDb.withTenant(async (tx) => {
      const own = await ownDoctorId(tx, actor);
      const visit = await findClinicalVisit(tx, actor, visitId, own);
      const { prefix, today } = await this.dayInfo(tx, actor);
      const note = await this.findNote(tx, actor, visit.id);
      await this.audit(tx, actor, AUDIT.noteRead, 'opd_visit', visit.id, {
        consultationStatus: note?.status ?? null,
        addenda: note?.addenda.length ?? 0,
      });
      return {
        visit: toVisitSummary(visit, prefix, today),
        doctorDetails: await loadDoctorDetails(tx, actor, visit.doctorProfileId, note),
        /** Pen writing: is the conversion to text on, and may a mouse write on a computer (hospital settings). */
        handwriting: await this.ink.settings(tx, actor.tenantId),
        ...(await this.noteView(tx, actor, note)),
      };
    });
  }

  /**
   * Phase 2.3: what a person who may only PRINT (reception, nurse) gets: the note and the vitals of a
   * COMPLETED visit of the branch. A visit that is not completed is refused, so nobody reads a draft
   * through this route. It goes through the same read (and the same audit line) as the notes screen.
   */
  async printData<V>(
    visitId: string,
    actor: Actor,
    readVitals: (visitId: string, actor: Actor) => Promise<V>,
  ) {
    const consultation = await this.getNote(visitId, actor);
    if (
      consultation.visit.status !== 'COMPLETED' ||
      consultation.consultation?.status !== 'COMPLETED'
    ) {
      throw clinicalError(409, E.VISIT_NOT_COMPLETED, { status: consultation.visit.status });
    }
    return { consultation, vitals: await readVitals(visitId, actor) };
  }

  // -------------------------------------------------------------------------------- helpers

  /** A doctor acts on their own visit: the profile, the row lock and the visit (404 otherwise). */
  private async doctorContext(
    tx: TenantTx,
    actor: Actor,
    visitId: string,
  ): Promise<{ own: string; visit: ClinicalVisitRow }> {
    const own = await ownDoctorId(tx, actor);
    if (!own) {
      throw clinicalError(403, E.DOCTOR_PROFILE_REQUIRED);
    }
    await lockVisit(tx, actor, visitId, own);
    return { own, visit: await findClinicalVisit(tx, actor, visitId, own) };
  }

  private requireInConsultation(visit: ClinicalVisitRow): void {
    if (visit.status !== 'IN_CONSULTATION') {
      throw clinicalError(409, E.VISIT_NOT_IN_CONSULTATION, { status: visit.status });
    }
  }

  /** The note as the screens read it, with the pen writing of its blocks. */
  private async noteView(tx: TenantTx, actor: Actor, note: NoteRow | null) {
    if (!note) {
      return toNoteView(null);
    }
    return toNoteView(
      note,
      await this.ink.view(tx, actor.tenantId, note.id),
      await this.ink.versionFields(tx, actor.tenantId, note.id),
    );
  }

  async findNote(tx: TenantTx, actor: Actor, visitId: string) {
    return tx.consultation.findFirst({
      where: { tenantId: actor.tenantId, visitId },
      include: NOTE_INCLUDE,
    });
  }

  private async dayInfo(
    tx: TenantTx,
    actor: Actor,
  ): Promise<{ prefix: string; today: Date; startOfToday: Date }> {
    const settings = await tx.opdSettings.findUnique({ where: { tenantId: actor.tenantId } });
    const timeZone = settings?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone;
    const now = this.clock.now();
    const { hour, minute } = zonedParts(now, timeZone);
    // Zones differ from UTC by whole minutes, so seconds and milliseconds are the same everywhere.
    const sinceMidnightMs =
      (hour * 60 + minute) * 60_000 + now.getUTCSeconds() * 1000 + now.getUTCMilliseconds();
    return {
      prefix: settings?.tokenPrefix ?? OPD_SETTINGS_DEFAULTS.tokenPrefix,
      today: localDate(now, timeZone),
      startOfToday: new Date(now.getTime() - sinceMidnightMs),
    };
  }

  /** Follow-up date: a real calendar day, not before the visit day, within the allowed span. */
  private parseFollowUp(raw: string | undefined, visitDate: Date): Date | null {
    if (raw === undefined || raw === '') {
      return null;
    }
    const date = new Date(`${raw}T00:00:00.000Z`);
    const real = !Number.isNaN(date.getTime()) && isoDate(date) === raw;
    const days = (date.getTime() - visitDate.getTime()) / C.msPerDay;
    if (!real || days < 0 || days > C.followUpMaxDays) {
      throw clinicalError(400, E.FOLLOW_UP_DATE_INVALID);
    }
    return date;
  }

  /**
   * Checks every row (one of medicineId / medicineName, no blank text) and turns listed medicines
   * into a true copy of the hospital list (only ACTIVE medicines of THIS hospital).
   */
  private async resolvePrescription(tx: TenantTx, actor: Actor, items: PrescriptionItemDto[]) {
    const listedIds = [
      ...new Set(items.map((i) => i.medicineId).filter((id): id is string => id !== undefined)),
    ];
    const medicines = await tx.medicine.findMany({
      where: { tenantId: actor.tenantId, id: { in: listedIds }, active: true },
      select: { id: true, name: true },
    });
    const nameById = new Map(medicines.map((m) => [m.id, m.name]));
    return items.map((item, index) => {
      const dose = clean(item.dose);
      const frequency = clean(item.frequency);
      const duration = clean(item.duration);
      const typedName = clean(item.medicineName);
      const listed = item.medicineId !== undefined;
      if (
        dose === null ||
        frequency === null ||
        duration === null ||
        listed === (item.medicineName !== undefined) ||
        (!listed && typedName === null)
      ) {
        throw clinicalError(400, E.PRESCRIPTION_ITEM_INVALID, { index });
      }
      let medicineId: string | null = null;
      let medicineName = typedName ?? '';
      if (listed) {
        const name = nameById.get(item.medicineId!);
        if (name === undefined) {
          throw clinicalError(400, E.MEDICINE_NOT_FOUND, { index });
        }
        medicineId = item.medicineId!;
        medicineName = name;
      }
      return {
        medicineId,
        medicineName,
        isUnlisted: !listed,
        dose,
        frequency,
        duration,
        instructions: clean(item.instructions),
      };
    });
  }

  private async audit(
    tx: TenantTx,
    actor: Actor,
    action: string,
    entityType: string,
    entityId: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        branchId: actor.branchId,
        action,
        entityType,
        entityId,
        metadata: metadata as Prisma.InputJsonValue,
      },
    });
  }
}
