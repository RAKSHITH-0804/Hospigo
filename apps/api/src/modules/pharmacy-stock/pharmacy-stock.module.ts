import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { PharmacyStockController } from './pharmacy-stock.controller';

/** Pharmacy stock engine. Empty on purpose in P1-0 (health route only); tables arrive in P1-1. */
@Module({
  imports: [AccessModule],
  controllers: [PharmacyStockController],
})
export class PharmacyStockModule {}
