import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { NumberingModule } from '../numbering/numbering.module';
import { OpdPricesModule } from '../opd-prices/opd-prices.module';
import { RadiologyReportsModule } from '../radiology-reports/radiology-reports.module';
import { IpdAccountController } from './ipd-account.controller';
import { IpdAccountService } from './ipd-account.service';
import { IpdAdmissionsController } from './ipd-admissions.controller';
import { IpdAdmissionsService } from './ipd-admissions.service';
import { IpdBoardService } from './ipd-board.service';
import { IpdCancelRequestsController } from './ipd-cancel-requests.controller';
import { IpdCancelRequestsService } from './ipd-cancel-requests.service';
import { IpdDepositsController } from './ipd-deposits.controller';
import { IpdDepositsService } from './ipd-deposits.service';
import { IpdEarlierResultsController } from './ipd-earlier-results.controller';
import { IpdEarlierResultsService } from './ipd-earlier-results.service';
import { IpdOccupancy } from './ipd-occupancy';
import { IpdOrdersController } from './ipd-orders.controller';
import { IpdOrdersService } from './ipd-orders.service';
import { IpdProceduresController } from './ipd-procedures.controller';
import { IpdProceduresService } from './ipd-procedures.service';
import { IpdRefundsController } from './ipd-refunds.controller';
import { IpdRefundsService } from './ipd-refunds.service';
import { IpdSetupController } from './ipd-setup.controller';
import { IpdSetupService } from './ipd-setup.service';
import { IpdTallyController } from './ipd-tally.controller';
import { IpdTallyService } from './ipd-tally.service';
import { IpdVisitingController } from './ipd-visiting.controller';
import { IpdVisitingService } from './ipd-visiting.service';
import { IpdWaitingController } from './ipd-waiting.controller';
import { IpdWaitingService } from './ipd-waiting.service';

/** Inpatient: wards, rooms, beds, room rates and (later steps) admissions. */
@Module({
  imports: [AuthModule, AccessModule, NumberingModule, OpdPricesModule, RadiologyReportsModule],
  controllers: [
    IpdSetupController,
    IpdAdmissionsController,
    IpdAccountController,
    IpdDepositsController,
    IpdRefundsController,
    IpdTallyController,
    IpdWaitingController,
    IpdProceduresController,
    IpdCancelRequestsController,
    IpdOrdersController,
    IpdVisitingController,
    IpdEarlierResultsController,
  ],
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    IpdOccupancy,
    IpdSetupService,
    IpdBoardService,
    IpdAdmissionsService,
    IpdAccountService,
    IpdDepositsService,
    IpdRefundsService,
    IpdTallyService,
    IpdWaitingService,
    IpdProceduresService,
    IpdCancelRequestsService,
    IpdOrdersService,
    IpdVisitingService,
    IpdEarlierResultsService,
  ],
  // the Home dashboard shows the same numbers
  exports: [IpdWaitingService],
})
export class IpdModule {}
