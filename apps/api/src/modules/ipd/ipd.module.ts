import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { IpdBoardService } from './ipd-board.service';
import { IpdOccupancy } from './ipd-occupancy';
import { IpdSetupController } from './ipd-setup.controller';
import { IpdSetupService } from './ipd-setup.service';

/** Inpatient: wards, rooms, beds, room rates and (later steps) admissions. */
@Module({
  imports: [AuthModule, AccessModule],
  controllers: [IpdSetupController],
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    IpdOccupancy,
    IpdSetupService,
    IpdBoardService,
  ],
})
export class IpdModule {}
