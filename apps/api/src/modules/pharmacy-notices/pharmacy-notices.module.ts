import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { PharmacyNoticesController } from './pharmacy-notices.controller';
import { PharmacyNoticesService } from './pharmacy-notices.service';
import { AuthModule } from '../auth/auth.module';

/** The in-app notices of the Pharmacy (the smallest notification there is). */
@Module({
  imports: [AuthModule, AccessModule],
  controllers: [PharmacyNoticesController],
  providers: [{ provide: CLOCK, useClass: SystemClock }, PharmacyNoticesService],
  exports: [PharmacyNoticesService],
})
export class PharmacyNoticesModule {}
