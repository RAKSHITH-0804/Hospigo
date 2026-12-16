import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { RadiologyStatusController } from './radiology-status.controller';
import { RadiologyStatusService } from './radiology-status.service';
import { RadiologyWorkController } from './radiology-work.controller';
import { RadiologyWorkService } from './radiology-work.service';

/** Radiology R4: the technician's work list and the steps of a scan. */
@Module({
  imports: [AuthModule, AccessModule],
  controllers: [RadiologyWorkController, RadiologyStatusController],
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    RadiologyWorkService,
    RadiologyStatusService,
  ],
  exports: [RadiologyWorkService],
})
export class RadiologyWorkModule {}
