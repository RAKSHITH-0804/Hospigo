import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { OpdInvestigationsModule } from '../opd-investigations/opd-investigations.module';
import { RadiologyOrdersController } from './radiology-orders.controller';

/** Radiology R2: the reception list of ordered scans. */
@Module({
  imports: [AuthModule, AccessModule, OpdInvestigationsModule],
  controllers: [RadiologyOrdersController],
})
export class RadiologyOrdersModule {}
