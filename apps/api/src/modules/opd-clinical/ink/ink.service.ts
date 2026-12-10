import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '../../../generated/prisma';
import { CLOCK, type Clock } from '../../../common/clock';
import { runWithContext } from '../../../common/request-context';
import type { ApiEnv } from '../../../config/env';
import { TenantDb, type TenantTx } from '../../../database/tenant-db';
import type { Actor } from '../../opd-visits/opd-visits.service';
import { findClinicalVisit, lockVisit, ownDoctorId } from '../clinical-visit';
import { OPD_CLINICAL_AUDIT as AUDIT } from '../opd-clinical.config';
import { clinicalError, ClinicalErrorCode as E } from '../opd-clinical.errors';
import {
  HANDWRITING_ENGINE,
  HandwritingEngineError,
  type HandwritingEngine,
} from './engine/handwriting-engine';
import { INK_CONFIG as C, INK_FIELDS, type InkColumn, type InkUrlField } from './ink.config';
import { INK_QUEUE, type InkJobData, type InkQueue } from './ink.queue';
import { checkInk, hasInk, type InkDoc } from './strokes';

export type InkFieldView = {
  source: 'TYPED' | 'PEN';
  strokes: InkDoc | null;
  convertedText: string | null;
  /** PENDING for more than 10 minutes is shown as FAILED (the doctor types the text). */
  status: 'NONE' | 'PENDING' | 'DONE' | 'FAILED';
  updatedAt: string;
};
export type InkView = Partial<Record<InkColumn, InkFieldView>>;

const COLUMN_OF_ENUM = {
  SYMPTOMS: 'complaints',
  DIAGNOSIS: 'diagnosis',
  ADVICE: 'advice',
} as const;

type InkRow = Prisma.ConsultationNoteInkGetPayload<object>;

export type InkChange =
  { column: InkColumn; strokes: InkDoc } | { column: InkColumn; source: 'TYPED' };

/**
 * Pen writing of the note blocks. The API stores the strokes FIRST, then a background job converts them to text on
 * our own server. A failed or switched-off engine never blocks the doctor: the strokes stay, the text stays empty
 * and the doctor types it. The converted text is also written into the old note column (complaints, diagnosis,
 * advice) so search, amend versions and old reports keep working. The audit holds ids and field names, never writing.
 */
@Injectable()
export class InkService {
  private readonly logger = new Logger(InkService.name);

  constructor(
    private readonly tenantDb: TenantDb,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(HANDWRITING_ENGINE) private readonly engine: HandwritingEngine,
    @Inject(INK_QUEUE) private readonly queue: InkQueue,
    @Inject(ConfigService) private readonly config: ConfigService<ApiEnv, true>,
  ) {}

  /** The hospital's switch AND an installed engine: conversion happens only when both are on. */
  async conversionOn(tx: TenantTx, tenantId: string): Promise<boolean> {
    const settings = await tx.opdSettings.findUnique({ where: { tenantId } });
    return (settings?.handwritingConversion ?? true) && (await this.engine.isAvailable());
  }

  /** What the notes screen needs to know: is the conversion on, and may a mouse write on a computer. */
  async settings(
    tx: TenantTx,
    tenantId: string,
  ): Promise<{ conversionOn: boolean; allowMouse: boolean }> {
    const row = await tx.opdSettings.findUnique({ where: { tenantId } });
    return {
      conversionOn: await this.conversionOn(tx, tenantId),
      allowMouse: row?.penAllowMouse ?? false,
    };
  }

  async engineAvailable(): Promise<boolean> {
    return this.engine.isAvailable();
  }

  // ------------------------------------------------------------------------------------ read

  /** The live ink of one note, by note column. Rows of an Admin's older versions are not included. */
  async view(tx: TenantTx, tenantId: string, consultationId: string): Promise<InkView> {
    const rows = await tx.consultationNoteInk.findMany({
      where: { tenantId, consultationId, versionId: null },
    });
    const out: InkView = {};
    for (const row of rows) {
      out[COLUMN_OF_ENUM[row.field]] = this.toView(row);
    }
    return out;
  }

  /** Which versions hold an older copy of which block (the writing itself is not sent, only that it exists). */
  async versionFields(
    tx: TenantTx,
    tenantId: string,
    consultationId: string,
  ): Promise<Record<string, InkColumn[]>> {
    const rows = await tx.consultationNoteInk.findMany({
      where: { tenantId, consultationId, versionId: { not: null } },
      select: { field: true, versionId: true },
    });
    const out: Record<string, InkColumn[]> = {};
    for (const r of rows) {
      (out[r.versionId as string] ??= []).push(COLUMN_OF_ENUM[r.field]);
    }
    return out;
  }

  private toView(row: InkRow): InkFieldView {
    const stale =
      row.conversionStatus === 'PENDING' &&
      this.clock.now().getTime() - row.updatedAt.getTime() > C.pendingStaleMs;
    return {
      source: row.source,
      strokes: row.strokes as unknown as InkDoc,
      convertedText: row.convertedText,
      status: stale ? 'FAILED' : row.conversionStatus,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /**
   * The state of the conversions of the doctor's OWN visit (no strokes): what the notes screen asks while a block says
   * Converting. Not an audited note read: it carries only the status and the converted text of what the doctor just wrote.
   */
  async status(visitId: string, actor: Actor) {
    return this.tenantDb.withTenant(async (tx) => {
      const own = await ownDoctorId(tx, actor);
      if (!own) {
        throw clinicalError(403, E.DOCTOR_PROFILE_REQUIRED);
      }
      const visit = await findClinicalVisit(tx, actor, visitId, own);
      const rows = await tx.consultationNoteInk.findMany({
        where: { tenantId: actor.tenantId, visitId: visit.id, versionId: null },
      });
      const ink: Partial<
        Record<InkColumn, Pick<InkFieldView, 'status' | 'convertedText' | 'updatedAt' | 'source'>>
      > = {};
      for (const row of rows) {
        const v = this.toView(row);
        ink[COLUMN_OF_ENUM[row.field]] = {
          source: v.source,
          status: v.status,
          convertedText: v.convertedText,
          updatedAt: v.updatedAt,
        };
      }
      return { ink };
    });
  }

  // ----------------------------------------------------------------------------------- write

  /** The doctor saves the writing of one block (strokes) or puts it back to typing (source TYPED). DRAFT note only. */
  async save(
    visitId: string,
    field: InkUrlField,
    body: { strokes?: unknown; source?: string },
    actor: Actor,
  ) {
    const { column, field: fieldEnum } = INK_FIELDS[field];
    let doc: InkDoc | null = null;
    let points = 0;
    if (body.source === 'TYPED') {
      doc = null;
    } else {
      const checked = checkInk(body.strokes);
      if (!checked.ok) {
        throw clinicalError(
          checked.reason === 'TOO_LARGE' ? 413 : 400,
          checked.reason === 'TOO_LARGE' ? E.INK_TOO_LARGE : E.INK_INVALID,
        );
      }
      doc = checked.doc;
      points = checked.points;
    }
    const result = await this.tenantDb.withTenant(async (tx) => {
      const own = await ownDoctorId(tx, actor);
      if (!own) {
        throw clinicalError(403, E.DOCTOR_PROFILE_REQUIRED);
      }
      await lockVisit(tx, actor, visitId, own);
      const visit = await findClinicalVisit(tx, actor, visitId, own);
      if (visit.status !== 'IN_CONSULTATION') {
        throw clinicalError(409, E.VISIT_NOT_IN_CONSULTATION, { status: visit.status });
      }
      const note =
        (await tx.consultation.findFirst({
          where: { tenantId: actor.tenantId, visitId: visit.id },
        })) ??
        (await tx.consultation.create({
          data: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            visitId: visit.id,
            doctorProfileId: own,
          },
        }));
      if (note.status === 'COMPLETED') {
        throw clinicalError(409, E.NOTE_ALREADY_COMPLETED);
      }
      const existing = await tx.consultationNoteInk.findFirst({
        where: {
          tenantId: actor.tenantId,
          consultationId: note.id,
          field: fieldEnum,
          versionId: null,
        },
      });
      let row: InkRow | null = existing;
      let queued: string | null = null;
      if (doc === null) {
        // back to typing: the strokes stay (Write again), the text is the typed text
        if (existing) {
          row = await tx.consultationNoteInk.update({
            where: { id: existing.id },
            data: { source: 'TYPED' },
          });
        }
      } else if (!hasInk(doc)) {
        // "Clear page": nothing written any more, the block is typed again
        if (existing) {
          row = await tx.consultationNoteInk.update({
            where: { id: existing.id },
            data: {
              source: 'TYPED',
              strokes: doc as unknown as Prisma.InputJsonValue,
              conversionStatus: 'NONE',
            },
          });
        }
      } else {
        const convert = await this.conversionOn(tx, actor.tenantId);
        const data = {
          source: 'PEN' as const,
          strokes: doc as unknown as Prisma.InputJsonValue,
          conversionStatus: convert ? ('PENDING' as const) : ('NONE' as const),
        };
        row = existing
          ? await tx.consultationNoteInk.update({ where: { id: existing.id }, data })
          : await tx.consultationNoteInk.create({
              data: {
                ...data,
                tenantId: actor.tenantId,
                branchId: actor.branchId,
                consultationId: note.id,
                visitId: visit.id,
                field: fieldEnum,
              },
            });
        queued = convert ? row.id : null;
      }
      await this.audit(tx, actor, AUDIT.inkSaved, row?.id ?? note.id, {
        visitId: visit.id,
        field: column,
        source: doc === null || !hasInk(doc) ? 'TYPED' : 'PEN',
        points,
      });
      return { ink: row ? this.toView(row) : null, queued };
    });
    if (result.queued) {
      await this.enqueue(actor, result.queued);
    }
    return { field: column, ink: result.ink };
  }

  /** "Convert again": the same strokes are read once more (after a failure, or when the switch was off). */
  async convertAgain(visitId: string, field: InkUrlField, actor: Actor) {
    const { column, field: fieldEnum } = INK_FIELDS[field];
    const result = await this.tenantDb.withTenant(async (tx) => {
      const own = await ownDoctorId(tx, actor);
      if (!own) {
        throw clinicalError(403, E.DOCTOR_PROFILE_REQUIRED);
      }
      await lockVisit(tx, actor, visitId, own);
      const visit = await findClinicalVisit(tx, actor, visitId, own);
      if (visit.status !== 'IN_CONSULTATION') {
        throw clinicalError(409, E.VISIT_NOT_IN_CONSULTATION, { status: visit.status });
      }
      const row = await tx.consultationNoteInk.findFirst({
        where: {
          tenantId: actor.tenantId,
          visitId: visit.id,
          field: fieldEnum,
          versionId: null,
          source: 'PEN',
        },
      });
      if (!row) {
        throw clinicalError(404, E.NOTE_NOT_FOUND);
      }
      const convert = await this.conversionOn(tx, actor.tenantId);
      const updated = await tx.consultationNoteInk.update({
        where: { id: row.id },
        data: { conversionStatus: convert ? 'PENDING' : 'FAILED', updatedAt: this.clock.now() },
      });
      await this.audit(tx, actor, AUDIT.inkSaved, row.id, {
        visitId: visit.id,
        field: column,
        source: 'PEN',
        again: true,
      });
      return { ink: this.toView(updated), queued: convert ? row.id : null };
    });
    if (result.queued) {
      await this.enqueue(actor, result.queued);
    }
    return { field: column, ink: result.ink };
  }

  /**
   * The note text was saved (typed, or the converted text edited): a block that is filled by pen keeps its
   * converted text in step with what the doctor typed.
   */
  async followText(
    tx: TenantTx,
    tenantId: string,
    consultationId: string,
    text: Record<InkColumn, string | null>,
  ): Promise<void> {
    const rows = await tx.consultationNoteInk.findMany({
      where: { tenantId, consultationId, versionId: null, source: 'PEN' },
    });
    for (const row of rows) {
      const next = text[COLUMN_OF_ENUM[row.field]];
      // while a conversion is running the typed text stays in the note column only; the job decides what wins
      if (row.conversionStatus !== 'PENDING' && (row.convertedText ?? null) !== next) {
        await tx.consultationNoteInk.update({
          where: { id: row.id },
          data: { convertedText: next, conversionStatus: 'DONE' },
        });
      }
    }
  }

  /** True when this note has pen writing in a block that counts for "the note is not empty". */
  async hasPenText(tx: TenantTx, tenantId: string, consultationId: string): Promise<boolean> {
    const count = await tx.consultationNoteInk.count({
      where: {
        tenantId,
        consultationId,
        versionId: null,
        source: 'PEN',
        field: { in: ['SYMPTOMS', 'DIAGNOSIS'] },
      },
    });
    return count > 0;
  }

  /**
   * Admin amend: for each changed block the live ink is COPIED to a history row of this version first, then the live
   * row is changed (the database refuses the change if the copy is missing). The version row already exists.
   * Returns the ids of rows that need converting (after the transaction).
   */
  async amend(
    tx: TenantTx,
    actor: Actor,
    note: { id: string; visitId: string },
    versionId: string,
    changes: InkChange[],
  ): Promise<string[]> {
    const convert = await this.conversionOn(tx, actor.tenantId);
    const toConvert: string[] = [];
    for (const change of changes) {
      const fieldEnum = (
        Object.values(INK_FIELDS).find((f) => f.column === change.column) as {
          field: 'SYMPTOMS' | 'DIAGNOSIS' | 'ADVICE';
        }
      ).field;
      const live = await tx.consultationNoteInk.findFirst({
        where: {
          tenantId: actor.tenantId,
          consultationId: note.id,
          field: fieldEnum,
          versionId: null,
        },
      });
      if (live) {
        await tx.consultationNoteInk.create({
          data: {
            tenantId: live.tenantId,
            branchId: live.branchId,
            consultationId: live.consultationId,
            visitId: live.visitId,
            field: live.field,
            source: live.source,
            strokes: live.strokes as Prisma.InputJsonValue,
            convertedText: live.convertedText,
            conversionStatus: live.conversionStatus,
            versionId,
          },
        });
      }
      if ('source' in change) {
        if (live) {
          await tx.consultationNoteInk.update({
            where: { id: live.id },
            data: { source: 'TYPED' },
          });
        }
      } else {
        const data = {
          source: 'PEN' as const,
          strokes: change.strokes as unknown as Prisma.InputJsonValue,
          conversionStatus: convert ? ('PENDING' as const) : ('NONE' as const),
        };
        const row = live
          ? await tx.consultationNoteInk.update({ where: { id: live.id }, data })
          : await tx.consultationNoteInk.create({
              data: {
                ...data,
                tenantId: actor.tenantId,
                branchId: actor.branchId,
                consultationId: note.id,
                visitId: note.visitId,
                field: fieldEnum,
              },
            });
        if (convert) {
          toConvert.push(row.id);
        }
      }
      await this.audit(tx, actor, AUDIT.inkAmended, note.id, {
        visitId: note.visitId,
        versionId,
        field: change.column,
      });
    }
    return toConvert;
  }

  async enqueue(actor: Actor, inkId: string): Promise<void> {
    const data: InkJobData = {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      userId: actor.userId,
      inkId,
    };
    try {
      await this.queue.add(data);
    } catch (error) {
      // the strokes are saved; with no queue the block simply stays unconverted and the doctor types the text
      this.logger.warn(`Handwriting job not queued ink=${inkId}: ${(error as Error).message}`);
      await this.markFailed(data, 'QUEUE');
    }
  }

  // ------------------------------------------------------------------------------ background

  /** The background job: reads the strokes, asks the engine, stores the text. Never throws for an engine problem. */
  async process(job: InkJobData): Promise<void> {
    const actor: Actor = { tenantId: job.tenantId, userId: job.userId, branchId: job.branchId };
    await this.inContext(job, async () => {
      const row = await this.tenantDb.withTenant((tx) =>
        tx.consultationNoteInk.findFirst({
          where: { id: job.inkId, tenantId: job.tenantId, versionId: null },
        }),
      );
      if (!row || row.conversionStatus !== 'PENDING' || row.source !== 'PEN') {
        return;
      }
      const started = Date.now();
      let text: string | null = null;
      let outcome: 'DONE' | 'FAILED' = 'DONE';
      let reason: string | null = null;
      try {
        text = (
          await this.engine.recognise(row.strokes as unknown as InkDoc, {
            lineTimeoutMs:
              this.config.get('HANDWRITING_LINE_TIMEOUT_MS', { infer: true }) ??
              C.defaultLineTimeoutMs,
          })
        )
          .trim()
          .slice(0, C.convertedTextMaxLength);
      } catch (error) {
        outcome = 'FAILED';
        reason = error instanceof HandwritingEngineError ? error.reason : 'FAILED';
      }
      await this.tenantDb.withTenant(async (tx) => {
        const fresh = await tx.consultationNoteInk.findFirst({
          where: { id: row.id, tenantId: job.tenantId },
        });
        // the doctor wrote again (or went back to typing) while this ran: this result is out of date
        if (
          !fresh ||
          fresh.conversionStatus !== 'PENDING' ||
          fresh.updatedAt.getTime() !== row.updatedAt.getTime()
        ) {
          return;
        }
        const column = COLUMN_OF_ENUM[fresh.field];
        if (outcome === 'DONE' && text !== null) {
          const note = await tx.consultation.findFirst({
            where: { id: fresh.consultationId, tenantId: job.tenantId },
          });
          const previous = (fresh.convertedText ?? '').trim();
          const current = (note?.[column] ?? '').trim();
          // the old note column follows the conversion, unless the doctor already typed something else there:
          // then the typed text wins and is also what the block holds as its converted text
          const typedWins = note?.status === 'DRAFT' && current !== '' && current !== previous;
          await tx.consultationNoteInk.update({
            where: { id: fresh.id },
            data: { convertedText: typedWins ? current : text, conversionStatus: 'DONE' },
          });
          if (note?.status === 'DRAFT' && !typedWins) {
            await tx.consultation.update({
              where: { id: note.id },
              data: { [column]: text === '' ? null : text },
            });
          }
        } else {
          await tx.consultationNoteInk.update({
            where: { id: fresh.id },
            data: { conversionStatus: 'FAILED' },
          });
        }
        await this.audit(tx, actor, AUDIT.inkConverted, fresh.id, {
          visitId: fresh.visitId,
          field: column,
          status: outcome,
          reason,
          ms: Date.now() - started,
        });
      });
    });
  }

  private async markFailed(job: InkJobData, reason: string): Promise<void> {
    await this.inContext(job, () =>
      this.tenantDb.withTenant(async (tx) => {
        await tx.consultationNoteInk.updateMany({
          where: {
            id: job.inkId,
            tenantId: job.tenantId,
            versionId: null,
            conversionStatus: 'PENDING',
          },
          data: { conversionStatus: 'FAILED' },
        });
        await this.audit(
          tx,
          { tenantId: job.tenantId, userId: job.userId, branchId: job.branchId },
          AUDIT.inkConverted,
          job.inkId,
          {
            status: 'FAILED',
            reason,
          },
        );
      }),
    );
  }

  private inContext<T>(job: InkJobData, fn: () => Promise<T>): Promise<T> {
    return runWithContext(
      {
        tenantId: job.tenantId,
        userId: job.userId,
        kind: 'HOSPITAL',
        activeBranchId: job.branchId,
        requestId: randomUUID(),
      },
      fn,
    );
  }

  private async audit(
    tx: TenantTx,
    actor: Actor,
    action: string,
    entityId: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        branchId: actor.branchId,
        action,
        entityType: 'consultation_note_ink',
        entityId,
        metadata: metadata as Prisma.InputJsonValue,
      },
    });
  }
}
