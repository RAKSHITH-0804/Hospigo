import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { PharmacyNoticesModule } from '../pharmacy-notices/pharmacy-notices.module';
import { PharmacyStockModule } from '../pharmacy-stock/pharmacy-stock.module';
import { PharmacyTransfersController } from './pharmacy-transfers.controller';
import { PharmacyTransfersService } from './pharmacy-transfers.service';
import { AuthModule } from '../auth/auth.module';

/** Pharmacy P1c(a): stock transfer between branches, through the stock engine. */
@Module({
  imports: [AuthModule, AccessModule, PharmacyStockModule, PharmacyNoticesModule],
  controllers: [PharmacyTransfersController],
  providers: [{ provide: CLOCK, useClass: SystemClock }, PharmacyTransfersService],
})
export class PharmacyTransfersModule {}
