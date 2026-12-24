import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { NumberingModule } from '../numbering/numbering.module';
import { InvestigationsService } from './investigations.service';
import { OpdInvestigationsController } from './opd-investigations.controller';

@Module({
  imports: [AccessModule, NumberingModule],
  controllers: [OpdInvestigationsController],
  providers: [InvestigationsService],
  // the Radiology reception list and bill reuse it with a scan scope
  exports: [InvestigationsService],
})
export class OpdInvestigationsModule {}
