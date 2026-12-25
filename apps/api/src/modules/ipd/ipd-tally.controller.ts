import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import {
  RequireAnyPermission,
  RequirePermission,
  VisitingDoctorRoute,
} from '../access/permission.decorators';
import { AuditRead, NotSensitive } from '../activity/activity.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, idOf, type HttpReq } from './ipd-actor';
import { IpdTallyService } from './ipd-tally.service';
import { IPD_MODULE, IPD_PERMISSIONS as P } from './ipd.config';

const WRITE = [P.tallyWrite, { module: IPD_MODULE }] as const;
const SIGN = [P.tallySign, { module: IPD_MODULE }] as const;
/** The one money approval that also takes a signed charge back without its doctor. */
const APPROVE = [P.discountsApprove, { module: IPD_MODULE }] as const;

/** The billing tally: written by nurses or doctors, signed by the doctor, then charged. */
@ApiTags('ipd')
@ApiBearerAuth()
@Controller('ipd')
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class IpdTallyController {
  constructor(private readonly tally: IpdTallyService) {}

  @Get('procedures')
  @NotSensitive()
  @RequirePermission(...WRITE)
  @ApiOperation({ summary: 'The priced items a procedure can be' })
  procedures(@Req() req: HttpReq) {
    return this.tally.procedures(actorOf(req));
  }

  @Get('admissions/:id/tally')
  @VisitingDoctorRoute()
  @AuditRead('IPD_TALLY_VIEW', 'IPD_ADMISSION')
  @RequireAnyPermission([
    { code: P.tallyWrite, module: IPD_MODULE },
    { code: P.tallySign, module: IPD_MODULE },
    { code: P.chargesRead, module: IPD_MODULE },
  ])
  @ApiOperation({ summary: 'Visits and procedures of an admission, and which the caller may sign' })
  view(@Req() req: HttpReq, @Param('id') id: string) {
    return this.tally.view(actorOf(req), idOf(id));
  }

  @Post('admissions/:id/tally')
  @HttpCode(201)
  @RequirePermission(...WRITE)
  @ApiOperation({ summary: 'Write a consultant visit or a procedure into the tally' })
  add(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.tally.add(actorOf(req), idOf(id), body);
  }

  @Post('tally/sign')
  @VisitingDoctorRoute()
  @HttpCode(200)
  @RequirePermission(...SIGN)
  @ApiOperation({ summary: "Sign one's own entries, which charges them (all or none)" })
  sign(@Req() req: HttpReq, @Body() body: unknown) {
    return this.tally.sign(actorOf(req), body);
  }

  @Post('tally/:id/reverse')
  @HttpCode(201)
  @RequirePermission(...WRITE)
  @ApiOperation({ summary: 'Take an entry back with a reason; a signed one is signed again' })
  reverse(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.tally.reverse(actorOf(req), idOf(id), body);
  }

  @Post('tally/:id/take-back')
  @HttpCode(200)
  @RequirePermission(...APPROVE)
  @ApiOperation({ summary: 'Take a signed entry back without its doctor, with a reason (Admin)' })
  takeBack(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.tally.takeBackWithoutDoctor(actorOf(req), idOf(id), body);
  }

  @Post('tally/:id/fee')
  @HttpCode(200)
  @RequirePermission(...APPROVE)
  @ApiOperation({ summary: 'A different amount for one visit of an outside doctor, with a reason' })
  changeFee(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.tally.changeFee(actorOf(req), idOf(id), body);
  }

  @Get('tally/patients')
  @VisitingDoctorRoute()
  @AuditRead('IPD_VISITING_PATIENTS_VIEW', 'IPD_ADMISSION')
  @RequirePermission(...SIGN)
  @ApiOperation({ summary: "The patients of an outside doctor's own login" })
  patients(@Req() req: HttpReq) {
    return this.tally.patients(actorOf(req));
  }

  @Get('tally/unsigned')
  @VisitingDoctorRoute()
  @AuditRead('IPD_TALLY_UNSIGNED_VIEW', 'IPD_ADMISSION')
  @RequirePermission(...SIGN)
  @ApiOperation({ summary: "The doctor's own entries waiting for a signature" })
  unsigned(@Req() req: HttpReq) {
    return this.tally.unsigned(actorOf(req));
  }
}
