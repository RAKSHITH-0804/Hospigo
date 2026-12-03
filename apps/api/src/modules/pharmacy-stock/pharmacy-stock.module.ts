import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { StockEngine } from './engine/stock-engine.service';
import { PharmacyMedicinesController } from './pharmacy-medicines.controller';
import { PharmacyMedicinesService } from './pharmacy-medicines.service';
import { PharmacyStockController } from './pharmacy-stock.controller';
import { PharmacySuppliersController } from './pharmacy-suppliers.controller';
import { PharmacySuppliersService } from './pharmacy-suppliers.service';

/** Pharmacy stock engine. P1-0: health route. P1-1: the medicine master. P1-2: the supplier master. */
@Module({
  imports: [AccessModule],
  controllers: [PharmacyStockController, PharmacyMedicinesController, PharmacySuppliersController],
  providers: [PharmacyMedicinesService, PharmacySuppliersService, StockEngine],
  // the engine is module-agnostic: Stores and Inventory import it from here
  exports: [StockEngine],
})
export class PharmacyStockModule {}
