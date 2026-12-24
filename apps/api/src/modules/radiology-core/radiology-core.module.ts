import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { RadiologyCatalogueModule } from '../radiology-catalogue/radiology-catalogue.module';
import { RadiologyTotalsModule } from '../radiology-totals/radiology-totals.module';
import { RadiologyCoreController } from './radiology-core.controller';
import { RadiologyHomeService } from './radiology-home.service';

/** Radiology R0: the guarded health route and the dashboard. */
@Module({
  imports: [AuthModule, AccessModule, RadiologyCatalogueModule, RadiologyTotalsModule],
  controllers: [RadiologyCoreController],
  providers: [RadiologyHomeService],
})
export class RadiologyCoreModule {}
