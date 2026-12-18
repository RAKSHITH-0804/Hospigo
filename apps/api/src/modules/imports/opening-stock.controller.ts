import {
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
  BadRequestException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import type { AccessClaims, HospitalAccessClaims } from '../auth/token.types';
import { isHospitalTokenType } from '../auth/token.types';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { PHARMACY_STOCK_API_CONFIG } from '../pharmacy-stock/pharmacy-stock-api.config';
import { PHARMACY_MODULE_CODE } from '../pharmacy-stock/pharmacy-stock.config';
import { XLSX_CONTENT_TYPE } from './import.config';
import { ImportUploadInterceptor } from './imports.controller';
import { OPENING_STOCK_PERMISSIONS as P } from './opening-stock.config';
import { OpeningStockService } from './opening-stock.service';
import {
  PharmacyRateLimitGuard,
  PharmacyRateClass,
} from '../pharmacy-stock/pharmacy-rate-limit.guard';
import { NotSensitive } from '../activity/activity.decorators';

type HttpReq = { auth?: AccessClaims };
type HttpRes = { setHeader: (name: string, value: string) => unknown };
const MODULE = { module: PHARMACY_MODULE_CODE } as const;

/** Hospital, branch and user come ONLY from the verified token, never from the request. */
function actorOf(req: HttpReq): PharmacyActor {
  if (!req.auth || !isHospitalTokenType(req.auth.tokenType)) {
    throw new UnauthorizedException('Hospital token required');
  }
  const claims = req.auth as HospitalAccessClaims;
  return { tenantId: claims.tenantId, userId: claims.userId, branchId: claims.branchId };
}

function idOf(value: string): string {
  if (!PHARMACY_STOCK_API_CONFIG.idPattern.test(value))
    throw new BadRequestException('id is not valid');
  return value;
}

const wholeOrUndefined = (raw: string | undefined): number | undefined => {
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 1 ? n : undefined;
};

function sendXlsx(res: HttpRes, name: string, bytes: Buffer): StreamableFile {
  res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.setHeader('Cache-Control', 'no-store');
  return new StreamableFile(bytes);
}

/**
 * Pharmacy P1c(b): opening stock import. The Excel file is read and checked (preview, nothing posted), then
 * approved (posted through the stock engine) or undone as a whole. Uploading and reading need
 * pharmacy.stock.receive; approving and undoing need pharmacy.stock.adjust. The branch is the token's branch.
 */
@ApiTags('pharmacy')
@ApiBearerAuth()
@Controller('pharmacy/stock/opening-imports')
@UseGuards(PharmacyRateLimitGuard)
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class OpeningStockController {
  constructor(private readonly opening: OpeningStockService) {}

  @Get('template')
  @NotSensitive()
  @PharmacyRateClass('export')
  @RequirePermission(P.prepare, MODULE)
  @ApiOperation({ summary: 'The Excel template for the opening stock' })
  async template(@Res({ passthrough: true }) res: HttpRes) {
    return sendXlsx(res, 'opening-stock-template.xlsx', await this.opening.template());
  }

  @Post()
  @PharmacyRateClass('upload')
  @HttpCode(201)
  @RequirePermission(P.prepare, MODULE)
  @UseInterceptors(ImportUploadInterceptor)
  @ApiOperation({ summary: 'Upload the file and get the preview (nothing is posted)' })
  upload(@Req() req: HttpReq, @UploadedFile() file: { buffer?: Buffer; originalname?: string }) {
    return this.opening.upload(actorOf(req), file);
  }

  @Get()
  @NotSensitive()
  @RequirePermission(P.prepare, MODULE)
  @ApiOperation({ summary: 'The opening imports of this branch, newest first' })
  list(@Req() req: HttpReq, @Query('page') page?: string) {
    return this.opening.list(actorOf(req), wholeOrUndefined(page));
  }

  @Get(':id')
  @NotSensitive()
  @RequirePermission(P.prepare, MODULE)
  @ApiOperation({ summary: 'One import with its rows (filter=errors for the rows with a problem)' })
  one(
    @Req() req: HttpReq,
    @Param('id') id: string,
    @Query('filter') filter?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.opening.get(actorOf(req), idOf(id), {
      filter: filter === 'errors' ? 'errors' : 'all',
      page: wholeOrUndefined(page),
      pageSize: wholeOrUndefined(pageSize),
    });
  }

  @Get(':id/errors')
  @NotSensitive()
  @PharmacyRateClass('export')
  @RequirePermission(P.prepare, MODULE)
  @ApiOperation({ summary: 'Only the rows with a problem, as an Excel file' })
  async errors(
    @Req() req: HttpReq,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: HttpRes,
  ) {
    return sendXlsx(
      res,
      'opening-stock-errors.xlsx',
      await this.opening.errorsFile(actorOf(req), idOf(id)),
    );
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermission(P.post, MODULE)
  @ApiOperation({ summary: 'Post the opening stock (once per branch and financial year)' })
  approve(@Req() req: HttpReq, @Param('id') id: string) {
    return this.opening.approve(actorOf(req), idOf(id));
  }

  @Post(':id/undo')
  @HttpCode(200)
  @RequirePermission(P.post, MODULE)
  @ApiOperation({ summary: 'Undo the whole import (only while none of its stock has moved)' })
  undo(@Req() req: HttpReq, @Param('id') id: string) {
    return this.opening.undo(actorOf(req), idOf(id));
  }
}
