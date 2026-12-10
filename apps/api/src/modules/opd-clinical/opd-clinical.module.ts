import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ApiEnv } from '../../config/env';
import { AccessModule } from '../access/access.module';
import { NumberingModule } from '../numbering/numbering.module';
import { ConsultationService } from './consultation.service';
import { HANDWRITING_ENGINE } from './ink/engine/handwriting-engine';
import { TrocrEngine } from './ink/engine/trocr-engine';
import { UnavailableEngine } from './ink/engine/unavailable-engine';
import { InkProcessor } from './ink/ink.processor';
import { BullInkQueue, INK_QUEUE } from './ink/ink.queue';
import { InkService } from './ink/ink.service';
import { OpdClinicalController } from './opd-clinical.controller';
import { PatientHistoryController } from './patient-history.controller';
import { PatientHistoryService } from './patient-history.service';
import { VitalsService } from './vitals.service';

@Module({
  imports: [AccessModule, NumberingModule],
  controllers: [OpdClinicalController, PatientHistoryController],
  providers: [
    ConsultationService,
    VitalsService,
    PatientHistoryService,
    InkService,
    InkProcessor,
    BullInkQueue,
    { provide: INK_QUEUE, useExisting: BullInkQueue },
    {
      // the handwriting engine runs on our own server; with no model folder set, conversion is off
      provide: HANDWRITING_ENGINE,
      inject: [ConfigService],
      useFactory: (config: ConfigService<ApiEnv, true>) => {
        const dir = config.get('HANDWRITING_MODEL_DIR', { infer: true });
        return dir ? new TrocrEngine(dir) : new UnavailableEngine();
      },
    },
  ],
  exports: [InkService, HANDWRITING_ENGINE],
})
export class OpdClinicalModule {}
