import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { RadiologyCatalogueModule } from '../radiology-catalogue/radiology-catalogue.module';
import { RadiologyRateLimitGuard } from '../radiology-core/radiology-rate-limit.guard';
import { RadiologyTotalsController } from './radiology-totals.controller';
import { RadiologyTotalsService } from './radiology-totals.service';

/** Radiology R7: the admin totals (sales, counts, turnaround, low stock) and their Excel file. */
@Module({
  imports: [AuthModule, AccessModule, RadiologyCatalogueModule],
  controllers: [RadiologyTotalsController],
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    RadiologyTotalsService,
    RadiologyRateLimitGuard,
  ],
  exports: [RadiologyTotalsService],
})
export class RadiologyTotalsModule {}
