import { Injectable } from '@nestjs/common';
import { TenantDb } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { RadiologyConsumablesService } from '../radiology-catalogue/radiology-consumables.service';
import { RadiologyModalitiesService } from '../radiology-catalogue/radiology-modalities.service';
import { RadiologyTotalsService } from '../radiology-totals/radiology-totals.service';
import {
  RADIOLOGY_CONFIG as C,
  RADIOLOGY_MODULE_CODE,
  RADIOLOGY_PERMISSION as P,
} from './radiology.config';
import type { RadiologyActor } from './radiology-actor';

/**
 * The Radiology dashboard: ONE call. Each block is built and sent only when the caller holds the permission that
 * block belongs to, so a block the person may not see never leaves the server (money and totals join in R7).
 */
@Injectable()
export class RadiologyHomeService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    private readonly consumables: RadiologyConsumablesService,
    private readonly modalities: RadiologyModalitiesService,
    private readonly totals: RadiologyTotalsService,
  ) {}

  private can(code: string, actor: RadiologyActor): Promise<boolean> {
    return this.access.can(code, actor.branchId, RADIOLOGY_MODULE_CODE);
  }

  async home(actor: RadiologyActor) {
    const [seeOrders, seeStock, seeCatalogue, seeWork, seeReport, seeTotals] = await Promise.all([
      this.can(P.ordersRead, actor),
      this.can(P.stockRead, actor),
      this.can(P.catalogueRead, actor),
      this.can(P.worklistRead, actor),
      this.can(P.reportUpload, actor),
      this.can(P.reportsRead, actor),
    ]);
    const [orders, lowStock, catalogue, work, today] = await Promise.all([
      seeOrders ? this.pendingOrders(actor) : undefined,
      seeStock ? this.consumables.lowStock(actor) : undefined,
      seeCatalogue ? this.catalogue(actor) : undefined,
      seeWork || seeReport ? this.waiting(actor) : undefined,
      // rupees and totals: only for people who hold radiology.reports.read, built only for them
      seeTotals ? this.totals.today(actor) : undefined,
    ]);
    return {
      ...(orders ? { pendingOrders: orders } : {}),
      ...(work ? { work } : {}),
      ...(lowStock ? { lowStock: { items: lowStock } } : {}),
      ...(catalogue ? { catalogue } : {}),
      ...(today ? { totals: today } : {}),
    };
  }

  /** Scans the doctors ordered that no one has billed yet, in the active branch. */
  private pendingOrders(actor: RadiologyActor) {
    const where = {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      status: 'ORDERED' as const,
      chargeItem: { category: 'RADIOLOGY' as const },
    };
    return this.tenantDb.withTenant(async (tx) => {
      const [scans, visits] = await Promise.all([
        tx.investigationOrder.count({ where }),
        tx.investigationOrder.findMany({
          where,
          distinct: ['visitId'],
          select: { visitId: true },
          take: C.pendingMaxVisits,
        }),
      ]);
      return { scans, visits: visits.length };
    });
  }

  /** Paid scans waiting for the technician and for the radiologist's report, in the active branch. */
  private waiting(actor: RadiologyActor) {
    return this.tenantDb
      .withTenant(async (tx) => {
        const rows = await tx.radiologyStudy.groupBy({
          by: ['status'],
          where: { tenantId: actor.tenantId, branchId: actor.branchId },
          _count: { _all: true },
        });
        const n = (status: string) => rows.find((r) => r.status === status)?._count._all ?? 0;
        return { toScan: n('BILLED'), inProgress: n('IN_PROGRESS'), toReport: n('DONE') };
      })
      .then(async (counts) => ({
        ...counts,
        reportedToday: await this.totals.reportedToday(actor),
      }));
  }

  private catalogue(actor: RadiologyActor) {
    return this.tenantDb.withTenant(async (tx) => {
      const activeScans = await tx.chargeItem.count({
        where: {
          tenantId: actor.tenantId,
          kind: 'INVESTIGATION',
          category: 'RADIOLOGY',
          active: true,
        },
      });
      const on = await this.modalities.enabledIn(tx, actor.tenantId);
      return { activeScans, modalitiesOn: on.size };
    });
  }
}
