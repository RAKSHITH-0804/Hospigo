import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { NumberingModule } from '../numbering/numbering.module';
import { OpdMastersModule } from '../opd-masters/opd-masters.module';
import { ConsultationBillsController } from './consultation-bills.controller';
import { ConsultationBillsService } from './consultation-bills.service';
import { OpdVisitsController } from './opd-visits.controller';
import { OpdVisitsService } from './opd-visits.service';

@Module({
  imports: [AccessModule, NumberingModule, OpdMastersModule],
  controllers: [OpdVisitsController, ConsultationBillsController],
  providers: [OpdVisitsService, ConsultationBillsService],
})
export class OpdVisitsModule {}
