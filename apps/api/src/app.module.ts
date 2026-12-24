import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { envFilePath, validateEnv } from './config/env';
import { PrismaModule } from './database/prisma.module';
import { AccessModule } from './modules/access/access.module';
import { AuthModule } from './modules/auth/auth.module';
import { IndigoModule } from './modules/indigo/indigo.module';
import { HealthModule } from './modules/health/health.module';
import { ImportsModule } from './modules/imports/imports.module';
import { PatientAuthModule } from './modules/patient-auth/patient-auth.module';
import { NumberingModule } from './modules/numbering/numbering.module';
import { DoctorProfilesModule } from './modules/doctor-profiles/doctor-profiles.module';
import { ImagesModule } from './modules/images/images.module';
import { ActivityModule } from './modules/activity/activity.module';
import { UserPhotosModule } from './modules/user-photos/user-photos.module';
import { AccountModule } from './modules/account/account.module';
import { StaffModule } from './modules/staff/staff.module';
import { HospitalSettingsModule } from './modules/hospital-settings/hospital-settings.module';
import { OpdMastersModule } from './modules/opd-masters/opd-masters.module';
import { OpdClinicalModule } from './modules/opd-clinical/opd-clinical.module';
import { OpdInvestigationsModule } from './modules/opd-investigations/opd-investigations.module';
import { LeaveRequestsModule } from './modules/leave-requests/leave-requests.module';
import { MastersAdminModule } from './modules/masters-admin/masters-admin.module';
import { DoctorAvailabilityModule } from './modules/doctor-availability/availability.module';
import { OpdPricesModule } from './modules/opd-prices/opd-prices.module';
import { OpdRefundsModule } from './modules/opd-refunds/opd-refunds.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { TerminologyModule } from './modules/terminology/terminology.controller';
import { OpdReportsModule } from './modules/opd-reports/opd-reports.module';
import { PrintTemplatesModule } from './modules/print-templates/print-templates.module';
import { OpdVisitsModule } from './modules/opd-visits/opd-visits.module';
import { PatientsModule } from './modules/patients/patients.module';
import { PharmacyNoticesModule } from './modules/pharmacy-notices/pharmacy-notices.module';
import { PharmacyPrescriptionsModule } from './modules/pharmacy-prescriptions/pharmacy-prescriptions.module';
import { PharmacyBillingModule } from './modules/pharmacy-billing/pharmacy-billing.module';
import { PharmacyPurchaseOrdersModule } from './modules/pharmacy-purchase-orders/pharmacy-purchase-orders.module';
import { PharmacyStockActionsModule } from './modules/pharmacy-stock-actions/pharmacy-stock-actions.module';
import { PharmacyStockModule } from './modules/pharmacy-stock/pharmacy-stock.module';
import { PharmacyTransfersModule } from './modules/pharmacy-transfers/pharmacy-transfers.module';
import { RadiologyBillingModule } from './modules/radiology-billing/radiology-billing.module';
import { RadiologyWorkModule } from './modules/radiology-work/radiology-work.module';
import { RadiologyReportsModule } from './modules/radiology-reports/radiology-reports.module';
import { IpdModule } from './modules/ipd/ipd.module';
import { RadiologyCatalogueModule } from './modules/radiology-catalogue/radiology-catalogue.module';
import { RadiologyTotalsModule } from './modules/radiology-totals/radiology-totals.module';
import { RadiologyCoreModule } from './modules/radiology-core/radiology-core.module';
import { RadiologyOrdersModule } from './modules/radiology-orders/radiology-orders.module';
import { RadiologyReviewsModule } from './modules/radiology-reviews/radiology-reviews.module';
import { StorageModule } from './modules/storage/storage.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: envFilePath(),
      validate: validateEnv,
    }),
    PrismaModule,
    AuthModule,
    IndigoModule,
    PatientAuthModule,
    AccessModule,
    StorageModule,
    HealthModule,
    PatientsModule,
    ImportsModule,
    OpdMastersModule,
    HospitalSettingsModule,
    DoctorProfilesModule,
    ImagesModule,
    UserPhotosModule,
    ActivityModule,
    StaffModule,
    AccountModule,
    NumberingModule,
    OpdVisitsModule,
    OpdClinicalModule,
    OpdInvestigationsModule,
    OpdRefundsModule,
    PharmacyStockModule,
    PharmacyPrescriptionsModule,
    PharmacyNoticesModule,
    PharmacyTransfersModule,
    PharmacyPurchaseOrdersModule,
    PharmacyBillingModule,
    PharmacyStockActionsModule,
    RadiologyTotalsModule,
    IpdModule,
    RadiologyCoreModule,
    RadiologyCatalogueModule,
    RadiologyOrdersModule,
    RadiologyReviewsModule,
    RadiologyBillingModule,
    RadiologyWorkModule,
    RadiologyReportsModule,
    DashboardModule,
    TerminologyModule,
    OpdPricesModule,
    DoctorAvailabilityModule,
    MastersAdminModule,
    LeaveRequestsModule,
    OpdReportsModule,
    PrintTemplatesModule,
  ],
})
export class AppModule {}
