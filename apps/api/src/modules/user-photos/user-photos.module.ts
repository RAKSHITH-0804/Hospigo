import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AccountPhotoController, HqPhotoController } from './user-photos.controller';
import { UserPhotosService } from './user-photos.service';

@Module({
  imports: [AuthModule],
  controllers: [AccountPhotoController, HqPhotoController],
  providers: [UserPhotosService],
  exports: [UserPhotosService],
})
export class UserPhotosModule {}
