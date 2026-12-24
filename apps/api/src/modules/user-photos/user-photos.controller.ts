import {
  CallHandler,
  Controller,
  Delete,
  ExecutionContext,
  Get,
  HttpCode,
  Injectable,
  NestInterceptor,
  Param,
  PayloadTooLargeException,
  Put,
  Req,
  Res,
  StreamableFile,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import type { AccessClaims, HospitalAccessClaims, HqAccessClaims } from '../auth/token.types';
import { isHospitalTokenType, isHqTokenType } from '../auth/token.types';
import { opdError, OpdErrorCode } from '../opd-visits/opd-visit.errors';
import { PHOTO_CACHE_SECONDS, PHOTO_LIMITS } from './user-photos.config';
import { UserPhotosService } from './user-photos.service';
import { NotSensitive } from '../activity/activity.decorators';

type HttpReq = { auth?: AccessClaims };
type Upload = { buffer: Buffer } | undefined;
type ResLike = { set: (headers: Record<string, string>) => void };

const ReadOnePhoto = FileInterceptor('file', {
  limits: { fileSize: PHOTO_LIMITS.maxBytes + 1, files: 1, fields: 0, parts: 2 },
});

/** One file in the field "file", kept in memory; too big is `400 SETTINGS_INVALID { reason: 'TOO_BIG' }`. */
@Injectable()
export class PhotoUploadInterceptor extends ReadOnePhoto implements NestInterceptor {
  override async intercept(context: ExecutionContext, next: CallHandler) {
    try {
      return await super.intercept(context, next);
    } catch (error) {
      if (error instanceof PayloadTooLargeException) {
        throw opdError(400, OpdErrorCode.SETTINGS_INVALID, { field: 'file', reason: 'TOO_BIG' });
      }
      throw error;
    }
  }
}

function hospitalActor(req: HttpReq) {
  if (!req.auth || !isHospitalTokenType(req.auth.tokenType)) {
    throw new UnauthorizedException('Hospital token required');
  }
  const claims = req.auth as HospitalAccessClaims;
  return { tenantId: claims.tenantId, userId: claims.userId };
}

function hqActor(req: HttpReq): string {
  if (!req.auth || !isHqTokenType(req.auth.tokenType)) {
    throw new UnauthorizedException('HQ token required');
  }
  return (req.auth as HqAccessClaims).userId;
}

/** Private headers: the bytes are only ever shown as a picture to a signed-in person. */
function photoHeaders(found: { contentType: string; byteSize: number; sha256: string }) {
  return {
    'Content-Type': found.contentType,
    'Content-Length': String(found.byteSize),
    'Content-Disposition': 'inline',
    'Cache-Control': `private, max-age=${PHOTO_CACHE_SECONDS}`,
    ETag: `"${found.sha256}"`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  };
}

@ApiTags('account')
@Controller('account/photo')
@TokenKinds('HOSPITAL')
@ApiBearerAuth()
export class AccountPhotoController {
  constructor(private readonly photos: UserPhotosService) {}

  @Get(':userId')
  @NotSensitive()
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'The photo of a person of my hospital (private, never public)' })
  async get(
    @Req() req: HttpReq,
    @Param('userId') userId: string,
    @Res({ passthrough: true }) res: ResLike,
  ) {
    const found = await this.photos.openOfUser(hospitalActor(req), userId);
    res.set(photoHeaders(found));
    return new StreamableFile(found.stream);
  }

  @Put()
  @HttpCode(200)
  @AuthenticatedOnly()
  @UseInterceptors(PhotoUploadInterceptor)
  @ApiOperation({ summary: 'Add or change MY photo (JPG or PNG, up to 2 MB)' })
  async put(@Req() req: HttpReq, @UploadedFile() file: Upload) {
    return this.photos.replaceMine(hospitalActor(req), file?.buffer);
  }

  @Delete()
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Remove MY photo (the stored bytes are deleted)' })
  async remove(@Req() req: HttpReq) {
    await this.photos.removeMine(hospitalActor(req));
    return { ok: true };
  }
}

@ApiTags('indigo-console')
@Controller('indigo/me/photo')
@TokenKinds('HQ')
@ApiBearerAuth()
export class HqPhotoController {
  constructor(private readonly photos: UserPhotosService) {}

  @Get(':hqUserId')
  @NotSensitive()
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'The photo of an HQ person (HQ people only)' })
  async get(
    @Req() req: HttpReq,
    @Param('hqUserId') hqUserId: string,
    @Res({ passthrough: true }) res: ResLike,
  ) {
    hqActor(req);
    const found = await this.photos.openOfHq(hqUserId);
    res.set(photoHeaders(found));
    return new StreamableFile(found.stream);
  }

  @Put()
  @HttpCode(200)
  @AuthenticatedOnly()
  @UseInterceptors(PhotoUploadInterceptor)
  @ApiOperation({ summary: 'Add or change MY photo (HQ)' })
  async put(@Req() req: HttpReq, @UploadedFile() file: Upload) {
    return this.photos.replaceHq(hqActor(req), file?.buffer);
  }

  @Delete()
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Remove MY photo (HQ)' })
  async remove(@Req() req: HttpReq) {
    await this.photos.removeHq(hqActor(req));
    return { ok: true };
  }
}
