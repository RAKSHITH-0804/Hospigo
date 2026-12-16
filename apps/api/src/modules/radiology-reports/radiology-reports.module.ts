import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { MessagingModule } from '../messaging/messaging.module';
import { RadiologyRateLimitGuard } from '../radiology-core/radiology-rate-limit.guard';
import { RadiologyDeliveryController } from './radiology-delivery.controller';
import { RadiologyDeliveryService } from './radiology-delivery.service';
import { RadiologyReportsController } from './radiology-reports.controller';
import { RadiologyReportsService } from './radiology-reports.service';

/** Radiology R5: the report file, its versions and the log of who opened it. */
@Module({
  imports: [AuthModule, AccessModule, MessagingModule],
  controllers: [RadiologyReportsController, RadiologyDeliveryController],
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    RadiologyReportsService,
    RadiologyDeliveryService,
    RadiologyRateLimitGuard,
  ],
  exports: [RadiologyReportsService],
})
export class RadiologyReportsModule {}
