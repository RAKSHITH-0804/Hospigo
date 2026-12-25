import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  HANDWRITING_ENGINE,
  type HandwritingEngine,
} from '../opd-clinical/ink/engine/handwriting-engine';
import { CLOCK, type Clock } from '../../common/clock';
import { readHospitalNumber, writeHospitalNumber } from '../../database/hospital-number';
import { TenantDb } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { opdError, OpdErrorCode } from '../opd-visits/opd-visit.errors';
import {
  OPD_FOLLOW_UP_FREE_DAYS_MAX,
  OPD_FOLLOW_UP_FREE_DAYS_MIN,
  OPD_LONG_WAIT,
  OPD_REPEAT_VISIT_FREE_HOURS_MAX,
  OPD_REPEAT_VISIT_FREE_HOURS_MIN,
  OPD_SETTINGS_DEFAULTS,
  OPD_TEST_LOOKBACK_DAYS_MAX,
  OPD_TEST_LOOKBACK_DAYS_MIN,
} from './opd-settings.defaults';

export type OpdRules = {
  followUpFreeDays: number;
  repeatVisitFreeHours: number;
  /** Default paper of new documents (A4 or A5); the patient card is always the label. */
  defaultPrintPaper: 'A4' | 'A5';
  /** Print the patient card automatically after payment (off by default). */
  patientCardAutoPrint: boolean;
  /** Convert pen writing to text on the hospital's own server (on by default; needs the engine installed). */
  handwritingConversion: boolean;
  /** Let a mouse write on the pen page of a computer (off by default; only the pen writes on a tablet). */
  penAllowMouse: boolean;
  /** Days a lab test is remembered between the counter and the ward. */
  counterTestLookbackDays: number;
  /** Minutes of waiting after which the dashboard points a patient out. */
  longWaitMinutes: number;
};

export type OpdRulesView = OpdRules & {
  /** false until a hospital saves once: the values are then the documented defaults. */
  persisted: boolean;
  limits: {
    followUpFreeDays: { min: number; max: number };
    repeatVisitFreeHours: { min: number; max: number };
    counterTestLookbackDays: { min: number; max: number };
    longWaitMinutes: { min: number; max: number };
  };
  paperChoices: readonly ('A4' | 'A5')[];
  /** The long wait is one number for the hospital: true only with the right in every branch. */
  canEditLongWait: boolean;
  /** false when no handwriting model is installed on the server: the conversion switch cannot work then. */
  handwritingEngineAvailable: boolean;
};

const LIMITS = {
  followUpFreeDays: { min: OPD_FOLLOW_UP_FREE_DAYS_MIN, max: OPD_FOLLOW_UP_FREE_DAYS_MAX },
  repeatVisitFreeHours: {
    min: OPD_REPEAT_VISIT_FREE_HOURS_MIN,
    max: OPD_REPEAT_VISIT_FREE_HOURS_MAX,
  },
  counterTestLookbackDays: { min: OPD_TEST_LOOKBACK_DAYS_MIN, max: OPD_TEST_LOOKBACK_DAYS_MAX },
  longWaitMinutes: { min: OPD_LONG_WAIT.min, max: OPD_LONG_WAIT.max },
};

const PAPER_CHOICES = ['A4', 'A5'] as const;

function refuse(field: string, reason: string): never {
  throw opdError(400, OpdErrorCode.SETTINGS_INVALID, { field, reason });
}

function readWholeNumber(value: unknown, field: keyof typeof LIMITS): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const { min, max } = LIMITS[field];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    refuse(field, 'OUT_OF_RANGE');
  }
  return value;
}

/**
 * The two OPD rules a hospital sets itself: how many days a follow-up visit is free, and how many
 * hours a repeat visit to the same doctor is free. Only these two are written here; the token
 * prefix, time zone and tax settings are not part of this screen.
 */
@Injectable()
export class OpdRulesService {
  constructor(
    private readonly tenantDb: TenantDb,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly access: AccessService,
    @Optional() @Inject(HANDWRITING_ENGINE) private readonly engine?: HandwritingEngine,
  ) {}

  /** The same check as the other hospital-wide day settings. */
  private async everyBranch(): Promise<boolean> {
    const branches = await this.access.hospitalWideBranches('opd.settings.write', 'OPD');
    return branches.length > 0;
  }

  async get(tenantId: string): Promise<OpdRulesView> {
    const engineAvailable = (await this.engine?.isAvailable()) ?? false;
    const canEditLongWait = await this.everyBranch();
    return this.tenantDb.withTenant(async (tx) => {
      const row = await tx.opdSettings.findUnique({ where: { tenantId } });
      return {
        followUpFreeDays: row?.followUpFreeDays ?? OPD_SETTINGS_DEFAULTS.followUpFreeDays,
        repeatVisitFreeHours:
          row?.repeatVisitFreeHours ?? OPD_SETTINGS_DEFAULTS.repeatVisitFreeHours,
        defaultPrintPaper: row?.defaultPrintPaper === 'A4' ? 'A4' : 'A5',
        patientCardAutoPrint: row?.patientCardAutoPrint ?? false,
        handwritingConversion: row?.handwritingConversion ?? true,
        penAllowMouse: row?.penAllowMouse ?? false,
        counterTestLookbackDays:
          row?.counterTestLookbackDays ?? OPD_SETTINGS_DEFAULTS.counterTestLookbackDays,
        longWaitMinutes: await readHospitalNumber(tx, tenantId, OPD_LONG_WAIT),
        handwritingEngineAvailable: engineAvailable,
        persisted: row !== null,
        limits: LIMITS,
        paperChoices: PAPER_CHOICES,
        canEditLongWait,
      };
    });
  }

  async update(actor: { tenantId: string; userId: string }, body: unknown): Promise<OpdRulesView> {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      refuse('body', 'REQUIRED');
    }
    const input = body as Record<string, unknown>;
    const followUpFreeDays = readWholeNumber(input.followUpFreeDays, 'followUpFreeDays');
    const repeatVisitFreeHours = readWholeNumber(
      input.repeatVisitFreeHours,
      'repeatVisitFreeHours',
    );
    const counterTestLookbackDays = readWholeNumber(
      input.counterTestLookbackDays,
      'counterTestLookbackDays',
    );
    let longWaitMinutes = readWholeNumber(input.longWaitMinutes, 'longWaitMinutes');
    let defaultPrintPaper: 'A4' | 'A5' | undefined;
    if (input.defaultPrintPaper !== undefined) {
      if (!(PAPER_CHOICES as readonly unknown[]).includes(input.defaultPrintPaper)) {
        refuse('defaultPrintPaper', 'INVALID');
      }
      defaultPrintPaper = input.defaultPrintPaper as 'A4' | 'A5';
    }
    let patientCardAutoPrint: boolean | undefined;
    if (input.patientCardAutoPrint !== undefined) {
      if (typeof input.patientCardAutoPrint !== 'boolean') {
        refuse('patientCardAutoPrint', 'INVALID');
      }
      patientCardAutoPrint = input.patientCardAutoPrint;
    }
    const flags: { handwritingConversion?: boolean; penAllowMouse?: boolean } = {};
    for (const key of ['handwritingConversion', 'penAllowMouse'] as const) {
      if (input[key] !== undefined) {
        if (typeof input[key] !== 'boolean') {
          refuse(key, 'INVALID');
        }
        flags[key] = input[key] as boolean;
      }
    }
    // the long wait lives in hospital_settings: saved alone, it makes no OPD settings row
    const columns =
      followUpFreeDays !== undefined ||
      counterTestLookbackDays !== undefined ||
      repeatVisitFreeHours !== undefined ||
      defaultPrintPaper !== undefined ||
      patientCardAutoPrint !== undefined ||
      Object.keys(flags).length > 0;
    if (
      longWaitMinutes === undefined &&
      followUpFreeDays === undefined &&
      counterTestLookbackDays === undefined &&
      flags.handwritingConversion === undefined &&
      flags.penAllowMouse === undefined &&
      repeatVisitFreeHours === undefined &&
      defaultPrintPaper === undefined &&
      patientCardAutoPrint === undefined
    ) {
      refuse('body', 'REQUIRED');
    }

    const wide = longWaitMinutes === undefined || (await this.everyBranch());
    await this.tenantDb.withTenant(async (tx) => {
      // without the right in every branch the hospital's number may be sent back, never changed
      if (longWaitMinutes !== undefined && !wide) {
        const current = await readHospitalNumber(tx, actor.tenantId, OPD_LONG_WAIT);
        if (longWaitMinutes !== current) {
          throw opdError(403, OpdErrorCode.BRANCH_SCOPE_FORBIDDEN, { field: 'longWaitMinutes' });
        }
        longWaitMinutes = undefined;
        if (!columns) {
          return;
        }
      }
      if (longWaitMinutes !== undefined) {
        await writeHospitalNumber(
          tx,
          actor.tenantId,
          OPD_LONG_WAIT,
          longWaitMinutes,
          this.clock.now(),
        );
      }
      const existing = columns
        ? await tx.opdSettings.findUnique({ where: { tenantId: actor.tenantId } })
        : null;
      if (existing) {
        await tx.opdSettings.update({
          where: { id: existing.id },
          data: {
            ...(followUpFreeDays !== undefined ? { followUpFreeDays } : {}),
            ...(repeatVisitFreeHours !== undefined ? { repeatVisitFreeHours } : {}),
            ...(defaultPrintPaper !== undefined ? { defaultPrintPaper } : {}),
            ...(patientCardAutoPrint !== undefined ? { patientCardAutoPrint } : {}),
            ...(counterTestLookbackDays !== undefined ? { counterTestLookbackDays } : {}),
            ...flags,
          },
        });
      } else if (columns) {
        await tx.opdSettings.create({
          data: {
            tenantId: actor.tenantId,
            followUpFreeDays: followUpFreeDays ?? OPD_SETTINGS_DEFAULTS.followUpFreeDays,
            repeatVisitFreeHours:
              repeatVisitFreeHours ?? OPD_SETTINGS_DEFAULTS.repeatVisitFreeHours,
            tokenPrefix: OPD_SETTINGS_DEFAULTS.tokenPrefix,
            timezone: OPD_SETTINGS_DEFAULTS.timezone,
            ...(defaultPrintPaper !== undefined ? { defaultPrintPaper } : {}),
            ...(patientCardAutoPrint !== undefined ? { patientCardAutoPrint } : {}),
            ...(counterTestLookbackDays !== undefined ? { counterTestLookbackDays } : {}),
            ...flags,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: 'OPD_RULES_CHANGE',
          entityType: 'opd_settings',
          entityId: actor.tenantId,
          reason: 'OPD rules updated',
          metadata: {
            changed: [
              ...(followUpFreeDays !== undefined ? ['followUpFreeDays'] : []),
              ...(repeatVisitFreeHours !== undefined ? ['repeatVisitFreeHours'] : []),
              ...(defaultPrintPaper !== undefined ? ['defaultPrintPaper'] : []),
              ...(patientCardAutoPrint !== undefined ? ['patientCardAutoPrint'] : []),
              ...(counterTestLookbackDays !== undefined ? ['counterTestLookbackDays'] : []),
              ...(longWaitMinutes !== undefined ? ['longWaitMinutes'] : []),
              ...Object.keys(flags),
            ],
          },
        },
      });
    });
    return this.get(actor.tenantId);
  }
}
