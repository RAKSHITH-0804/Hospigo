import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { PharmacyMedicinesController } from './pharmacy-medicines.controller';
import { PharmacyMedicinesService } from './pharmacy-medicines.service';
import { PharmacyStockController } from './pharmacy-stock.controller';
import { PharmacySuppliersController } from './pharmacy-suppliers.controller';
import { PharmacySuppliersService } from './pharmacy-suppliers.service';

/** Pharmacy stock engine. P1-0: health route. P1-1: the medicine master. P1-2: the supplier master. */
@Module({
  imports: [AccessModule],
  controllers: [PharmacyStockController, PharmacyMedicinesController, PharmacySuppliersController],
  providers: [PharmacyMedicinesService, PharmacySuppliersService],
})
export class PharmacyStockModule {}
