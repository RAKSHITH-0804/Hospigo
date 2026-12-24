import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { HealthModule } from '../health/health.module';
import { ImagesModule } from '../images/images.module';
import { PrintTemplatesModule } from '../print-templates/print-templates.module';
import { MessagingModule } from '../messaging/messaging.module';
import { RadiologyCatalogueModule } from '../radiology-catalogue/radiology-catalogue.module';
import { HqPrintService } from './hq-print.service';
import { ImportsModule } from '../imports/imports.module';
import { HqActivityService } from './hq-activity.service';
import { HqMonitoringService } from './hq-monitoring.service';
import { HqPermissionsService } from './hq-permissions.service';
import { HqScopeService } from './hq-scope.service';
import { IndigoConsoleService } from './indigo-console.service';
import { IndigoController } from './indigo.controller';
import { IndigoImportsController } from './indigo-imports.controller';
import { IndigoImportsService } from './indigo-imports.service';
import { IndigoMessagingController } from './indigo-messaging.controller';
import { IndigoMessagingService } from './indigo-messaging.service';
import { IndigoRadiologyController } from './indigo-radiology.controller';
import { IndigoRadiologyService } from './indigo-radiology.service';
import { IndigoLibraryController } from './indigo-library.controller';
import { IndigoLibraryService } from './indigo-library.service';
import { IndigoSetupService } from './indigo-setup.service';

@Module({
  imports: [
    AuthModule,
    HealthModule,
    ImagesModule,
    ImportsModule,
    MessagingModule,
    PrintTemplatesModule,
    RadiologyCatalogueModule,
  ],
  controllers: [
    IndigoController,
    IndigoImportsController,
    IndigoLibraryController,
    IndigoRadiologyController,
    IndigoMessagingController,
  ],
  providers: [
    HqPrintService,
    HqMonitoringService,
    HqScopeService,
    HqPermissionsService,
    HqActivityService,
    IndigoImportsService,
    IndigoConsoleService,
    IndigoLibraryService,
    IndigoSetupService,
    IndigoRadiologyService,
    IndigoMessagingService,
  ],
})
export class IndigoModule {}
