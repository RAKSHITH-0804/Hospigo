import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { PharmacyMedicinesController } from './pharmacy-medicines.controller';
import { PharmacyMedicinesService } from './pharmacy-medicines.service';
import { PharmacyStockController } from './pharmacy-stock.controller';

/** Pharmacy stock engine. P1-0: health route. P1-1: the medicine master (list, one, create, update, branch subset, export). */
@Module({
  imports: [AccessModule],
  controllers: [PharmacyStockController, PharmacyMedicinesController],
  providers: [PharmacyMedicinesService],
})
export class PharmacyStockModule {}
