import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { ActivityRefusalFilter } from './activity.filter';
import { ActivityInterceptor } from './activity.interceptor';
import { ActivityService } from './activity.service';

@Global()
@Module({
  imports: [AuthModule],
  providers: [
    ActivityService,
    { provide: APP_INTERCEPTOR, useClass: ActivityInterceptor },
    { provide: APP_FILTER, useClass: ActivityRefusalFilter },
  ],
  exports: [ActivityService],
})
export class ActivityModule {}
