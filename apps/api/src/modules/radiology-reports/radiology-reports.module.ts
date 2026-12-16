import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { RadiologyReportsController } from './radiology-reports.controller';
import { RadiologyReportsService } from './radiology-reports.service';

/** Radiology R5: the report file, its versions and the log of who opened it. */
@Module({
  imports: [AuthModule, AccessModule],
  controllers: [RadiologyReportsController],
  providers: [{ provide: CLOCK, useClass: SystemClock }, RadiologyReportsService],
  exports: [RadiologyReportsService],
})
export class RadiologyReportsModule {}
