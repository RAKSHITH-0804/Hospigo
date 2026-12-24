import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { OpdPricesModule } from '../opd-prices/opd-prices.module';
import { RadiologyCatalogueController } from './radiology-catalogue.controller';
import { RadiologyConsumablesService } from './radiology-consumables.service';
import { RadiologyModalitiesService } from './radiology-modalities.service';
import { RadiologyScansService } from './radiology-scans.service';

/** Radiology R1: the scan catalogue, the kinds of scan Indigo switched on, and the contrast and film counts. */
@Module({
  imports: [AuthModule, AccessModule, OpdPricesModule],
  controllers: [RadiologyCatalogueController],
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    RadiologyModalitiesService,
    RadiologyScansService,
    RadiologyConsumablesService,
  ],
  exports: [RadiologyModalitiesService, RadiologyConsumablesService],
})
export class RadiologyCatalogueModule {}
