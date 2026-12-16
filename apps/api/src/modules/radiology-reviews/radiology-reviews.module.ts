import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../../common/clock';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { RadiologyReviewsController } from './radiology-reviews.controller';
import { RadiologyReviewsService } from './radiology-reviews.service';

/** Radiology batch 2 (item F): the Report review visit. */
@Module({
  imports: [AuthModule, AccessModule],
  controllers: [RadiologyReviewsController],
  providers: [{ provide: CLOCK, useClass: SystemClock }, RadiologyReviewsService],
})
export class RadiologyReviewsModule {}
