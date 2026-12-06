import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { PharmacyPrescriptionsController } from './pharmacy-prescriptions.controller';
import { PharmacyPrescriptionsService } from './pharmacy-prescriptions.service';
import { AuthModule } from '../auth/auth.module';

/** Pharmacy P2a: the prescription inbox. Reads OPD prescriptions, writes only its own two tables. */
@Module({
  imports: [AuthModule, AccessModule],
  controllers: [PharmacyPrescriptionsController],
  providers: [{ provide: CLOCK, useClass: SystemClock }, PharmacyPrescriptionsService],
  exports: [PharmacyPrescriptionsService],
})
export class PharmacyPrescriptionsModule {}
