import { Injectable, Logger } from '@nestjs/common';
import { getContext, runWithContext, type RequestContext } from '../../common/request-context';
import { HqPrismaService } from '../../database/hq-prisma.service';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import {
  ACTIVITY_LABEL_PATTERN,
  actionTypeOf,
  moduleOfPath,
  type ActivityActionType,
  type ActivityResult,
  type ActivitySource,
} from './activity.config';

/** What the request looked like to the central log (read from Express by the interceptor and the filter). */
export type RequestFacts = {
  method: string;
  /** The route as registered, for example /staff/:id/reset-password. */
  routePath: string;
  /** The id in the address, when the route has one. */
  paramId: string | null;
  /** The hospital named in an HQ address (/indigo/hospitals/:id/...), when it has one. */
  hospitalParam: string | null;
};

export type ActivityLine = {
  action: string;
  actionType?: ActivityActionType;
  entityType: string;
  entityId?: string | null;
  entityLabel?: string | null;
  result: ActivityResult;
  statusCode?: number | null;
  source: ActivitySource;
  module?: string;
  /** Field names or codes only, never content. */
  metadata?: Record<string, unknown>;
  /** Write this line even when a feature already wrote one of its own for the request. */
  ownLine?: boolean;
};

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const pickId = (value: string | undefined): string | null =>
  typeof value === 'string' && ID.test(value) ? value : null;

/**
 * The one writer of activity lines that are not written by a feature itself: the central interceptor
 * (every write, and the sensitive reads), the refusal filter (403) and the sign-in events. A hospital's
 * line goes to audit_logs through the hospital's own database door; an HQ line goes to hq_activity_log.
 * Nothing here reads or stores a body, a name of a patient or an amount.
 */
@Injectable()
export class ActivityService {
  private readonly logger = new Logger(ActivityService.name);

  constructor(
    private readonly tenantDb: TenantDb,
    private readonly hq: HqPrismaService,
  ) {}

  /** Names the record this request opened or changed (a UHID or a bill number). A text that is not a code is ignored. */
  label(code: string | null | undefined): void {
    const ctx = getContext();
    if (ctx && code && ACTIVITY_LABEL_PATTERN.test(code)) {
      ctx.activityLabel = code;
    }
  }

  factsOf(req: {
    method?: string;
    route?: { path?: string };
    baseUrl?: string;
    params?: Record<string, string | undefined>;
  }): RequestFacts {
    const routePath = `${req.baseUrl ?? ''}${req.route?.path ?? ''}` || '/';
    const id = req.params?.id ?? req.params?.patientId ?? req.params?.customerId;
    const paramId = typeof id === 'string' && ID.test(id) ? id : null;
    return {
      method: (req.method ?? 'GET').toUpperCase(),
      routePath,
      paramId,
      hospitalParam: routePath.startsWith('/indigo/hospitals/:id/')
        ? paramId
        : routePath.startsWith('/indigo/hospitals/:hospitalId')
          ? pickId(req.params?.hospitalId)
          : null,
    };
  }

  /** `staff/reset-password` from `/staff/:id/reset-password`: the fixed words of a route, no ids. */
  resourceOf(routePath: string): string {
    return (
      routePath
        .split('/')
        .filter((part) => part && !part.startsWith(':'))
        .join('/')
        .slice(0, 80) || 'root'
    );
  }

  /** A line for a request that went through the interceptor (a write, or a sensitive read). */
  async recordRequest(
    ctx: RequestContext,
    facts: RequestFacts,
    line: Omit<ActivityLine, 'entityType' | 'action'> &
      Partial<Pick<ActivityLine, 'entityType' | 'action'>>,
  ): Promise<void> {
    const action = line.action ?? `${facts.method} ${facts.routePath}`;
    await this.write(ctx, {
      ...line,
      action,
      entityType: line.entityType ?? this.resourceOf(facts.routePath),
      entityId: line.entityId === undefined ? facts.paramId : line.entityId,
      entityLabel: line.entityLabel ?? ctx.activityLabel ?? null,
      // the words of the route, not the HTTP verb written in front of the action, decide the kind
      actionType: line.actionType ?? actionTypeOf(line.action ?? facts.routePath, facts.method),
      module: line.module ?? ctx.activityModule ?? moduleOfPath(facts.routePath),
      metadata: { method: facts.method, route: facts.routePath, ...line.metadata },
      tenantOfHq: facts.hospitalParam,
    });
  }

  /** A sign-in event or any line the caller builds itself, for a person who may not have a request context yet. */
  async record(
    ctx: RequestContext,
    line: ActivityLine & { actorName?: string | null; branchId?: string | null },
  ): Promise<void> {
    await this.write(ctx, { ...line, tenantOfHq: null });
  }

  /** A line about an HQ sign-in that belongs to no HQ person (an unknown email) or to no hospital (an unknown code). */
  async recordHqLine(
    line: ActivityLine & { hqUserId?: string | null; hospitalId?: string | null },
  ) {
    await this.hq.hqActivityLog.createMany({
      data: [
        {
          hqUserId: line.hqUserId ?? null,
          tenantId: line.hospitalId ?? null,
          action: line.action,
          entityType: line.entityType,
          entityId: line.entityId ?? null,
          detail: (line.metadata ?? {}) as object,
          module: line.module ?? 'AUTH',
          actionType: line.actionType ?? actionTypeOf(line.action),
          result: line.result,
          statusCode: line.statusCode ?? null,
          source: line.source,
          requestId: getContext()?.requestId ?? null,
        },
      ],
    });
  }

  private async write(
    ctx: RequestContext,
    line: ActivityLine & {
      actorName?: string | null;
      branchId?: string | null;
      tenantOfHq: string | null;
    },
  ): Promise<void> {
    if (ctx.kind === 'HQ') {
      if (line.source !== 'AUTH' && line.result === 'SUCCESS') {
        // a feature already wrote its own line for this request
        const own = await this.hq.hqActivityLog.findFirst({
          where: { requestId: ctx.requestId },
          select: { id: true },
        });
        if (own) {
          return;
        }
      }
      await this.hq.hqActivityLog.createMany({
        data: [
          {
            hqUserId: ctx.userId,
            tenantId: line.tenantOfHq,
            action: line.action,
            entityType: line.entityType,
            entityId: line.entityId ?? null,
            detail: (line.metadata ?? {}) as object,
            module: line.module ?? 'HQ',
            actionType: line.actionType ?? actionTypeOf(line.action),
            result: line.result,
            statusCode: line.statusCode ?? null,
            source: line.source,
            requestId: ctx.requestId,
          },
        ],
      });
      return;
    }
    if (ctx.kind !== 'HOSPITAL' || !ctx.tenantId) {
      return;
    }
    const tenantId = ctx.tenantId;
    await runWithContext(ctx, () =>
      this.tenantDb.withTenant(async (tx) => {
        if (line.source !== 'AUTH' && line.result === 'SUCCESS' && !line.ownLine) {
          // a feature already wrote its own, richer line for this request (a write, or the opening of a record):
          // no second line for the same action
          const own = await tx.auditLog.findFirst({
            where: { tenantId, requestId: ctx.requestId },
            select: { id: true },
          });
          if (own) {
            return;
          }
        }
        const label = line.entityLabel ?? (await this.resolveLabel(tx, line));
        await tx.auditLog.create({
          data: {
            tenantId,
            actorUserId: ctx.userId,
            actorName: line.actorName ?? undefined,
            branchId: line.branchId ?? ctx.activeBranchId,
            action: line.action,
            entityType: line.entityType,
            entityId: line.entityId ?? null,
            entityLabel: label,
            metadata: (line.metadata ?? {}) as object,
            module: line.module ?? undefined,
            actionType: line.actionType ?? actionTypeOf(line.action),
            result: line.result,
            statusCode: line.statusCode ?? null,
            source: line.source,
            requestId: ctx.requestId,
          },
        });
      }),
    );
  }

  /**
   * The record as a code, found by the central log itself: the UHID of a patient, the number of a bill. Only
   * the code is read (never a name or an amount), and only when the service did not name the record already.
   */
  private async resolveLabel(
    tx: TenantTx,
    line: { entityType: string; entityId?: string | null },
  ): Promise<string | null> {
    const id = line.entityId;
    if (!id || !ID.test(id)) {
      return null;
    }
    let code: string | null | undefined;
    switch (line.entityType) {
      case 'PATIENT':
        code = (await tx.patient.findFirst({ where: { id }, select: { uhid: true } }))?.uhid;
        break;
      case 'PHARMACY_SALE':
        code = (await tx.pharmacySale.findFirst({ where: { id }, select: { saleNumber: true } }))
          ?.saleNumber;
        break;
      case 'RADIOLOGY_BILL':
        code = (await tx.bill.findFirst({ where: { id }, select: { billNumber: true } }))
          ?.billNumber;
        break;
      default:
        return null;
    }
    return code && ACTIVITY_LABEL_PATTERN.test(code) ? code : null;
  }

  /**
   * A line that must not break the request it describes (an ordinary hospital line). It is logged for the
   * server owner when it cannot be written. HQ lines are different: they stay fail-closed (the error is thrown).
   */
  async failOpen(ctx: RequestContext, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      if (ctx.kind === 'HQ') {
        throw error;
      }
      this.logger.error(
        `ACTIVITY LINE NOT WRITTEN request=${ctx.requestId}: ${(error as Error).message}`,
      );
    }
  }
}
