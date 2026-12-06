import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { PharmacyNoticesModule } from '../pharmacy-notices/pharmacy-notices.module';
import { PharmacyStockModule } from '../pharmacy-stock/pharmacy-stock.module';
import { PharmacyStockActionsController } from './pharmacy-stock-actions.controller';
import { PharmacyStockActionsService } from './pharmacy-stock-actions.service';
import { AuthModule } from '../auth/auth.module';

/** Pharmacy P4(b): write-off, expired disposal, supplier returns and the stock audit, through the stock engine. */
@Module({
  imports: [AuthModule, AccessModule, PharmacyStockModule, PharmacyNoticesModule],
  controllers: [PharmacyStockActionsController],
  providers: [{ provide: CLOCK, useClass: SystemClock }, PharmacyStockActionsService],
})
export class PharmacyStockActionsModule {}
