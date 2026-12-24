import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { ActivityController } from './activity.controller';
import { ActivityQueryService } from './activity-query.service';
import { ActivityRefusalFilter } from './activity.filter';
import { ActivityInterceptor } from './activity.interceptor';
import { ActivityService } from './activity.service';

@Global()
@Module({
  imports: [AuthModule, AccessModule],
  controllers: [ActivityController],
  providers: [
    ActivityService,
    ActivityQueryService,
    { provide: APP_INTERCEPTOR, useClass: ActivityInterceptor },
    { provide: APP_FILTER, useClass: ActivityRefusalFilter },
  ],
  exports: [ActivityService],
})
export class ActivityModule {}
