import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { OpdInvestigationsModule } from '../opd-investigations/opd-investigations.module';
import { CLOCK, SystemClock } from '../../common/clock';
import { RadiologyOrdersController } from './radiology-orders.controller';
import { RadiologyReceptionOrdersService } from './radiology-reception-orders.service';

/** Radiology R2: the reception list of ordered scans. */
@Module({
  imports: [AuthModule, AccessModule, OpdInvestigationsModule],
  controllers: [RadiologyOrdersController],
  providers: [{ provide: CLOCK, useClass: SystemClock }, RadiologyReceptionOrdersService],
})
export class RadiologyOrdersModule {}
