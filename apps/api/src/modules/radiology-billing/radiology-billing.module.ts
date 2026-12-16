import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { OpdInvestigationsModule } from '../opd-investigations/opd-investigations.module';
import { RadiologyBillingController } from './radiology-billing.controller';
import { RadiologyBillingService } from './radiology-billing.service';

/** Radiology R3: billing and payment of scans, the scan bill list and the receipt data. */
@Module({
  imports: [AuthModule, AccessModule, OpdInvestigationsModule],
  controllers: [RadiologyBillingController],
  providers: [RadiologyBillingService],
})
export class RadiologyBillingModule {}
