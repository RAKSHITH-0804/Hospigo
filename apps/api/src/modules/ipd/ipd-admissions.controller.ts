import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermission } from '../access/permission.decorators';
import { AuditRead, NotSensitive } from '../activity/activity.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { actorOf, idOf, type HttpReq } from './ipd-actor';
import { IpdAdmissionsService, type AdmissionFilter } from './ipd-admissions.service';
import { invalid } from './ipd-errors';
import { IPD_MODULE, IPD_PERMISSIONS as P } from './ipd.config';

const READ = [P.admissionsRead, { module: IPD_MODULE }] as const;
const ALLOT = [P.bedsAllot, { module: IPD_MODULE }] as const;
// held by the Admin and Super Admin roles only: for cancelling and for moving the admission time
const ADMIN = [P.setupWrite, { module: IPD_MODULE }] as const;

const STATUSES: readonly AdmissionFilter['status'][] = ['in', 'discharged', 'all'];

function filterOf(query: Record<string, unknown>): AdmissionFilter {
  const one = (key: string) => (typeof query[key] === 'string' ? (query[key] as string) : '');
  const status = (one('status') || 'in') as AdmissionFilter['status'];
  if (!STATUSES.includes(status)) invalid('status', 'CHOICE_INVALID');
  const page = Number(one('page') || '1');
  const billing = one('billing');
  if (billing && billing !== 'insurance' && billing !== 'selfpay') {
    invalid('billing', 'CHOICE_INVALID');
  }
  return {
    status,
    consultantId: one('doctorId') ? idOf(one('doctorId'), 'doctorId') : null,
    categoryId: one('categoryId') ? idOf(one('categoryId'), 'categoryId') : null,
    insured: billing ? billing === 'insurance' : null,
    q: one('q'),
    page: Number.isInteger(page) && page >= 1 && page <= 100_000 ? page : 1,
  };
}

/** Admissions, bed allotment and transfers of the active branch. */
@ApiTags('ipd')
@ApiBearerAuth()
@Controller('ipd')
@TokenKinds('HOSPITAL')
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class IpdAdmissionsController {
  constructor(private readonly admissions: IpdAdmissionsService) {}

  @Get('dashboard')
  @NotSensitive()
  @RequirePermission(P.boardRead, { module: IPD_MODULE })
  @ApiOperation({
    summary: 'Beds in use and free, admitted today, waiting, and admissions of the last 7 days',
  })
  dashboard(@Req() req: HttpReq) {
    return this.admissions.dashboard(actorOf(req));
  }

  @Get('doctors')
  @NotSensitive()
  @RequirePermission(...READ)
  @ApiOperation({ summary: 'Active doctors of the branch (the admitting consultant)' })
  doctors(@Req() req: HttpReq) {
    return this.admissions.doctors(actorOf(req));
  }

  @Get('rooms')
  @NotSensitive()
  @RequireAnyPermission([
    { code: P.admissionsRead, module: IPD_MODULE },
    { code: P.bedsAllot, module: IPD_MODULE },
  ])
  @ApiOperation({ summary: 'Room categories and free beds, with no patient (bed picker, filter)' })
  rooms(@Req() req: HttpReq) {
    return this.admissions.rooms(actorOf(req));
  }

  @Get('room-rates')
  @NotSensitive()
  @RequireAnyPermission([
    { code: P.admissionsCreate, module: IPD_MODULE },
    { code: P.bedsAllot, module: IPD_MODULE },
  ])
  @ApiOperation({ summary: 'Rate per day of each room category (to explain rooms to the family)' })
  roomRates(@Req() req: HttpReq) {
    return this.admissions.roomRates(actorOf(req));
  }

  @Get('admissions')
  @AuditRead('IPD_ADMISSIONS_VIEW', 'IPD_ADMISSION')
  @RequirePermission(...READ)
  @ApiOperation({
    summary: 'Admissions of the branch: status, doctor, category, billing, name/IP/bed',
  })
  list(@Req() req: HttpReq, @Query() query: Record<string, unknown>) {
    return this.admissions.list(actorOf(req), filterOf(query));
  }

  @Get('admissions/:id')
  @AuditRead('IPD_ADMISSION_VIEW', 'IPD_ADMISSION')
  @RequirePermission(...READ)
  @ApiOperation({ summary: 'Patient file overview: admission details and bed history' })
  detail(@Req() req: HttpReq, @Param('id') id: string) {
    return this.admissions.detail(actorOf(req), idOf(id));
  }

  @Get('admissions/:id/slip')
  @AuditRead('IPD_ADMISSION_SLIP_PRINT', 'IPD_ADMISSION', 'PRINT')
  @RequirePermission(...READ)
  @ApiOperation({ summary: 'The data of the admission slip (logged as a print)' })
  slip(@Req() req: HttpReq, @Param('id') id: string) {
    return this.admissions.detail(actorOf(req), idOf(id));
  }

  @Post('admissions')
  @HttpCode(201)
  @RequirePermission(P.admissionsCreate, { module: IPD_MODULE })
  @ApiOperation({
    summary: 'Admit a patient; with bedId also needs ipd.beds.allot, without it the patient waits',
  })
  admit(@Req() req: HttpReq, @Body() body: unknown) {
    return this.admissions.admit(actorOf(req), body);
  }

  @Post('admissions/:id/bed')
  @HttpCode(200)
  @RequirePermission(...ALLOT)
  @ApiOperation({ summary: 'Give a bed to a waiting patient' })
  allot(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.admissions.allot(actorOf(req), idOf(id), body);
  }

  @Post('admissions/:id/transfer')
  @HttpCode(200)
  @RequirePermission(...ALLOT)
  @ApiOperation({ summary: 'Move to another bed; the old bed is then being cleaned' })
  transfer(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.admissions.transfer(actorOf(req), idOf(id), body);
  }

  @Put('admissions/:id/details')
  @RequirePermission(P.admissionsCreate, { module: IPD_MODULE })
  @ApiOperation({ summary: 'Correct the details typed at admission; old values are kept' })
  edit(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.admissions.edit(actorOf(req), idOf(id), body);
  }

  @Post('admissions/:id/billing')
  @HttpCode(200)
  @RequirePermission(P.insuranceManage, { module: IPD_MODULE })
  @ApiOperation({ summary: 'Change the billing type after admission, with a reason' })
  changeBilling(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.admissions.changeBilling(actorOf(req), idOf(id), body);
  }

  @Post('admissions/:id/admitted-time')
  @HttpCode(200)
  @RequirePermission(...ADMIN)
  @ApiOperation({ summary: 'Admin: say when the patient was really admitted, with a reason' })
  correctTime(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.admissions.correctTime(actorOf(req), idOf(id), body);
  }

  @Post('admissions/:id/cancel')
  @HttpCode(200)
  @RequirePermission(...ADMIN)
  @ApiOperation({ summary: 'Admin: cancel an admission made in error; the bed goes to cleaning' })
  cancel(@Req() req: HttpReq, @Param('id') id: string, @Body() body: unknown) {
    return this.admissions.cancel(actorOf(req), idOf(id), body);
  }

  @Post('beds/:id/cleaned')
  @HttpCode(200)
  @RequirePermission(...ALLOT)
  @ApiOperation({ summary: 'Mark a bed cleaned: it is available again' })
  cleaned(@Req() req: HttpReq, @Param('id') id: string) {
    return this.admissions.markCleaned(actorOf(req), idOf(id));
  }
}
