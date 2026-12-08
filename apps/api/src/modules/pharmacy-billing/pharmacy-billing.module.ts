import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { PharmacyPrescriptionsModule } from '../pharmacy-prescriptions/pharmacy-prescriptions.module';
import { PharmacyStockModule } from '../pharmacy-stock/pharmacy-stock.module';
import { PharmacyBillingProfileController } from './pharmacy-billing-profile.controller';
import { PharmacyBillingProfileService } from './pharmacy-billing-profile.service';
import { PharmacyMedicineBillingController } from './pharmacy-medicine-billing.controller';
import { PharmacyMedicineBillingService } from './pharmacy-medicine-billing.service';
import { PharmacySalesController } from './pharmacy-sales.controller';
import { PharmacySalesService } from './pharmacy-sales.service';
import { PharmacyBillPrintService } from './pharmacy-bill-print.service';
import { PharmacyCreditController } from './pharmacy-credit.controller';
import { PharmacyCreditService } from './pharmacy-credit.service';
import { PharmacyOffersController } from './pharmacy-offers.controller';
import { PharmacyOffersService } from './pharmacy-offers.service';
import { PharmacyReturnsController } from './pharmacy-returns.controller';
import { PharmacyReturnsService } from './pharmacy-returns.service';
import { PharmacyShiftsController } from './pharmacy-shifts.controller';
import { PharmacyShiftsService } from './pharmacy-shifts.service';
import { PharmacyDashboardController } from './pharmacy-dashboard.controller';
import { PharmacyDashboardService } from './pharmacy-dashboard.service';
import { PharmacyReportsController } from './pharmacy-reports.controller';
import { PharmacyReportsService } from './pharmacy-reports.service';
import { PharmacyNumbering } from './pharmacy-numbering';

/** Pharmacy billing (Parts 8 to 19). Part 8: the business profile, number series and billing settings. */
@Module({
  imports: [AuthModule, AccessModule, PharmacyStockModule, PharmacyPrescriptionsModule],
  controllers: [
    PharmacyBillingProfileController,
    PharmacyMedicineBillingController,
    PharmacySalesController,
    PharmacyCreditController,
    PharmacyOffersController,
    PharmacyReturnsController,
    PharmacyShiftsController,
    PharmacyReportsController,
    PharmacyDashboardController,
  ],
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    PharmacyBillingProfileService,
    PharmacyMedicineBillingService,
    PharmacySalesService,
    PharmacyBillPrintService,
    PharmacyCreditService,
    PharmacyOffersService,
    PharmacyReturnsService,
    PharmacyShiftsService,
    PharmacyReportsService,
    PharmacyDashboardService,
    PharmacyNumbering,
  ],
  exports: [PharmacyNumbering],
})
export class PharmacyBillingModule {}
