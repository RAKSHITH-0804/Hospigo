import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { ImagesModule } from '../images/images.module';
import { MessagingModule } from '../messaging/messaging.module';
import { PrintTemplatesModule } from '../print-templates/print-templates.module';
import { RadiologyRateLimitGuard } from '../radiology-core/radiology-rate-limit.guard';
import { RadiologyDeliveryController } from './radiology-delivery.controller';
import { RadiologyDeliveryService } from './radiology-delivery.service';
import { RadiologyReportPdfService } from './radiology-report-pdf.service';
import { RadiologyReportsController } from './radiology-reports.controller';
import { RadiologyReportsService } from './radiology-reports.service';
import { RadiologySendFileService } from './radiology-send-file.service';
import { RadiologySettingsController } from './radiology-settings.controller';
import { RadiologySettingsService } from './radiology-settings.service';

/** Radiology R5: the report (file or typed), its versions, the log of who opened it, sending it and the settings. */
@Module({
  imports: [AuthModule, AccessModule, MessagingModule, ImagesModule, PrintTemplatesModule],
  controllers: [
    RadiologyReportsController,
    RadiologyDeliveryController,
    RadiologySettingsController,
  ],
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    RadiologyReportsService,
    RadiologyDeliveryService,
    RadiologySettingsService,
    RadiologyReportPdfService,
    RadiologySendFileService,
    RadiologyRateLimitGuard,
  ],
  exports: [RadiologyReportsService],
})
export class RadiologyReportsModule {}
