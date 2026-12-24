import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { OpdPricesModule } from '../opd-prices/opd-prices.module';
import { PatientsModule } from '../patients/patients.module';
import { PharmacyStockModule } from '../pharmacy-stock/pharmacy-stock.module';
import { StaffModule } from '../staff/staff.module';
import { StaffCredentialVault } from './staff-credentials.vault';
import { ImportBatchService } from './import-batch.service';
import { ImportsController } from './imports.controller';
import { ImportsService } from './imports.service';
import { OpeningStockController } from './opening-stock.controller';
import { OpeningStockService } from './opening-stock.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    AuthModule,
    PatientsModule,
    AccessModule,
    OpdPricesModule,
    PharmacyStockModule,
    StaffModule,
  ],
  controllers: [ImportsController, OpeningStockController],
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    ImportBatchService,
    ImportsService,
    StaffCredentialVault,
    OpeningStockService,
  ],
  exports: [ImportBatchService, ImportsService, StaffCredentialVault],
})
export class ImportsModule {}
