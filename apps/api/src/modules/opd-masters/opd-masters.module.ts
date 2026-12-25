import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { OpdClinicalModule } from '../opd-clinical/opd-clinical.module';
import { DoctorAvailabilityService } from './doctor-availability.service';
import { AccessModule } from '../access/access.module';
import { OpdRulesService } from './opd-rules.service';
import { OpdSettingsService } from './opd-settings.service';
import { PriceService } from './price.service';

@Module({
  imports: [AccessModule, OpdClinicalModule],
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    PriceService,
    DoctorAvailabilityService,
    OpdSettingsService,
    OpdRulesService,
  ],
  exports: [PriceService, DoctorAvailabilityService, OpdSettingsService, OpdRulesService],
})
export class OpdMastersModule {}
