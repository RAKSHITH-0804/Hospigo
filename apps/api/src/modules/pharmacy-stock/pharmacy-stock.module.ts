import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { PharmacyNoticesModule } from '../pharmacy-notices/pharmacy-notices.module';
import { StockEngine } from './engine/stock-engine.service';
import { PharmacyMedicinesController } from './pharmacy-medicines.controller';
import { PharmacyMedicinesService } from './pharmacy-medicines.service';
import { PharmacyStockApiController } from './pharmacy-stock-api.controller';
import { PharmacyStockApiService } from './pharmacy-stock-api.service';
import { PharmacyStockController } from './pharmacy-stock.controller';
import { PharmacySuppliersController } from './pharmacy-suppliers.controller';
import { PharmacySuppliersService } from './pharmacy-suppliers.service';
import { AuthModule } from '../auth/auth.module';

/** Pharmacy stock engine. P1-0: health route. P1-1: the medicine master. P1-2: the supplier master. P1-4a: the stock routes. */
@Module({
  imports: [AuthModule, AccessModule, PharmacyNoticesModule],
  controllers: [
    PharmacyStockController,
    PharmacyMedicinesController,
    PharmacySuppliersController,
    PharmacyStockApiController,
  ],
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    PharmacyMedicinesService,
    PharmacySuppliersService,
    PharmacyStockApiService,
    StockEngine,
  ],
  // the engine is module-agnostic: Stores and Inventory import it from here
  exports: [StockEngine],
})
export class PharmacyStockModule {}
