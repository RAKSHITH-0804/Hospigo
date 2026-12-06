import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { PharmacyStockModule } from '../pharmacy-stock/pharmacy-stock.module';
import {
  PharmacyPurchaseOrdersController,
  PharmacySupplierPricesController,
} from './pharmacy-purchase-orders.controller';
import { PharmacyPurchaseOrdersService } from './pharmacy-purchase-orders.service';
import { AuthModule } from '../auth/auth.module';

/** Pharmacy P1b: purchase orders, receiving against an order, and the supplier price history. */
@Module({
  imports: [AuthModule, AccessModule, PharmacyStockModule],
  controllers: [PharmacyPurchaseOrdersController, PharmacySupplierPricesController],
  providers: [{ provide: CLOCK, useClass: SystemClock }, PharmacyPurchaseOrdersService],
})
export class PharmacyPurchaseOrdersModule {}
