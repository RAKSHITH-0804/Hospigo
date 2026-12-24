import { ForbiddenException, HttpException, Injectable } from '@nestjs/common';
import { HqPrismaService } from '../../database/hq-prisma.service';
import { RadiologyModalitiesService } from '../radiology-catalogue/radiology-modalities.service';
import { parseModalitiesBody } from '../radiology-catalogue/radiology-catalogue.rules';
import { RADIOLOGY_AUDIT } from '../radiology-core/radiology.config';
import { RadiologyRuleError } from '../radiology-core/radiology-errors';
import { HqPermissionsService } from './hq-permissions.service';
import { HqScopeService } from './hq-scope.service';

/**
 * Radiology R1: Indigo switches on the kinds of scan (X-ray, USG, CT, ...) a hospital offers. The hospital admin then
 * adds scans and prices only inside those kinds. Same rule as the module switch: permission hq.modules, and the
 * hospital must be one the HQ user may see. The hospital must hold the Radiology module.
 */
@Injectable()
export class IndigoRadiologyService {
  constructor(
    private readonly hq: HqPrismaService,
    private readonly scope: HqScopeService,
    private readonly perms: HqPermissionsService,
    private readonly modalities: RadiologyModalitiesService,
  ) {}

  private async need(hqUserId: string, hospitalId: string): Promise<void> {
    await this.perms.require(hqUserId, 'hq.modules');
    const visible = await this.scope.hospitals(hqUserId);
    if (!visible.some((h) => h.id === hospitalId)) {
      throw new ForbiddenException();
    }
  }

  async list(hqUserId: string, hospitalId: string) {
    await this.need(hqUserId, hospitalId);
    return this.modalities.listForHospital(hospitalId);
  }

  async set(hqUserId: string, hospitalId: string, body: unknown) {
    await this.need(hqUserId, hospitalId);
    let wanted;
    try {
      wanted = parseModalitiesBody(body);
    } catch (error) {
      if (error instanceof RadiologyRuleError) {
        throw new HttpException(
          { statusCode: 400, code: 'INDIGO_INVALID', field: error.field, reason: error.reason },
          400,
        );
      }
      throw error;
    }
    const subscription = await this.hq.hospitalModuleSubscription.findFirst({
      where: { tenantId: hospitalId, isActive: true, module: { code: 'RADIOLOGY' } },
      select: { id: true },
    });
    if (!subscription) {
      throw new HttpException(
        {
          statusCode: 400,
          code: 'INDIGO_INVALID',
          field: 'modalities',
          reason: 'HOSPITAL_DOES_NOT_HOLD_MODULE',
        },
        400,
      );
    }
    const { before, after } = await this.modalities.replaceForHospital(
      hospitalId,
      hqUserId,
      wanted,
    );
    const metadata = { before, after };
    await this.hq.auditLog.createMany({
      data: [
        {
          tenantId: hospitalId,
          actorUserId: null,
          action: RADIOLOGY_AUDIT.modalitiesChange,
          entityType: 'hospital',
          entityId: hospitalId,
          metadata: { hqUserId, ...metadata } as object,
        },
      ],
    });
    await this.perms.activity(
      hqUserId,
      hospitalId,
      RADIOLOGY_AUDIT.modalitiesChange,
      'hospital',
      hospitalId,
      metadata,
    );
    return this.list(hqUserId, hospitalId);
  }
}
