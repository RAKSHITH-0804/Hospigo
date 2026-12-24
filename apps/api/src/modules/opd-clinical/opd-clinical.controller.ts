import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import type { AccessClaims, HospitalAccessClaims } from '../auth/token.types';
import { isHospitalTokenType } from '../auth/token.types';
import type { Actor } from '../opd-visits/opd-visits.service';
import { ConsultationService } from './consultation.service';
import {
  AddendumDto,
  AmendConsultationDto,
  InkSaveDto,
  RecordVitalsDto,
  SaveNoteDto,
  SavePrescriptionDto,
} from './dto/clinical.dto';
import { INK_URL_FIELDS, type InkUrlField } from './ink/ink.config';
import { InkService } from './ink/ink.service';
import { OPD_CLINICAL_CONFIG as C } from './opd-clinical.config';
import { VitalsService } from './vitals.service';
import { AuditRead, NotSensitive } from '../activity/activity.decorators';

/** An id as the database makes them (letters, digits, dash, underscore). */
const ID = /^[A-Za-z0-9_-]{1,64}$/;

type HttpReq = { auth?: AccessClaims };

function inkField(value: string): InkUrlField {
  if (!(INK_URL_FIELDS as string[]).includes(value)) {
    throw new BadRequestException('field must be symptoms, diagnosis or advice');
  }
  return value as InkUrlField;
}

/** Branch, tenant and user come ONLY from the verified token, never from the request. */
function actorOf(req: HttpReq): Actor {
  if (!req.auth || !isHospitalTokenType(req.auth.tokenType)) {
    throw new UnauthorizedException('Hospital token required');
  }
  const claims = req.auth as HospitalAccessClaims;
  return { tenantId: claims.tenantId, userId: claims.userId, branchId: claims.branchId };
}

@ApiTags('opd-clinical')
@Controller()
@TokenKinds('HOSPITAL')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid hospital token' })
export class OpdClinicalController {
  constructor(
    private readonly consultations: ConsultationService,
    private readonly vitals: VitalsService,
    private readonly ink: InkService,
  ) {}

  // ---------------------------------------------------------------------------- medicines

  @Get('opd/medicines')
  @NotSensitive()
  @RequirePermission('opd.masters.read', { module: 'OPD' })
  @ApiOperation({
    summary:
      'Search the active medicines list (name, code or composition) for the prescription picker',
  })
  async medicines(@Req() req: HttpReq, @Query('q') q?: string, @Query('limit') limit?: string) {
    const n = Number(limit);
    return this.consultations.searchMedicines(
      actorOf(req),
      typeof q === 'string' ? q : '',
      Number.isInteger(n) && n > 0 ? n : C.medicineSearchDefaultLimit,
    );
  }

  // ----------------------------------------------------------------------- queue and note

  @Get('opd/queue')
  @NotSensitive()
  @RequirePermission('opd.queue.read', { module: 'OPD' })
  @ApiOperation({
    summary:
      "Today's waiting and in-consultation visits of the active branch in payment order. A doctor sees only their own queue; others may narrow it with doctorProfileId.",
  })
  async queue(
    @Req() req: HttpReq,
    @Query('doctorProfileId') doctorProfileId?: string,
    @Query('branch') branch?: string,
  ) {
    if (branch !== undefined && branch !== 'ALL') {
      throw new BadRequestException('branch can only be ALL');
    }
    if (doctorProfileId !== undefined && doctorProfileId !== '' && !ID.test(doctorProfileId)) {
      throw new BadRequestException('doctorProfileId is not valid');
    }
    return this.consultations.queue(actorOf(req), doctorProfileId || undefined, branch === 'ALL');
  }

  @Post('opd/visits/:id/start')
  @HttpCode(200)
  @RequirePermission('opd.notes.write', { module: 'OPD' })
  @ApiOperation({
    summary: 'The assigned doctor starts the consultation (waiting -> in consultation)',
  })
  async start(@Req() req: HttpReq, @Param('id') id: string) {
    return this.consultations.start(id, actorOf(req));
  }

  @Get('opd/visits/:id/consultation')
  @AuditRead('CONSULTATION_VIEW', 'OPD_VISIT')
  @RequirePermission('opd.notes.read', { module: 'OPD' })
  @ApiOperation({
    summary:
      'Note, prescription and addenda of one visit (doctor: own visit; nurse: any visit of the branch). Every read is audited.',
  })
  async note(@Req() req: HttpReq, @Param('id') id: string) {
    return this.consultations.getNote(id, actorOf(req));
  }

  @Get('opd/visits/:id/print-data')
  @AuditRead('CONSULTATION_PRINT', 'OPD_VISIT', 'PRINT')
  @RequirePermission('opd.prints.clinical', { module: 'OPD' })
  @ApiOperation({
    summary:
      'The note and the vitals of a COMPLETED visit, only so the prescription and the patient report can be printed (Phase 2.3). Every read is audited.',
  })
  async printData(@Req() req: HttpReq, @Param('id') id: string) {
    return this.consultations.printData(id, actorOf(req), (visitId, actor) =>
      this.vitals.getForVisit(visitId, actor),
    );
  }

  @Put('opd/visits/:id/consultation')
  @HttpCode(200)
  @RequirePermission('opd.notes.write', { module: 'OPD' })
  @ApiOperation({ summary: 'Save the draft note (replaces the four note fields)' })
  async saveNote(@Req() req: HttpReq, @Param('id') id: string, @Body() body: SaveNoteDto) {
    return this.consultations.saveNote(id, body, actorOf(req));
  }

  @Put('opd/visits/:id/prescription')
  @HttpCode(200)
  @RequirePermission('opd.notes.write', { module: 'OPD' })
  @ApiOperation({ summary: 'Replace the whole prescription of the draft note' })
  async savePrescription(
    @Req() req: HttpReq,
    @Param('id') id: string,
    @Body() body: SavePrescriptionDto,
  ) {
    return this.consultations.savePrescription(id, body, actorOf(req));
  }

  @Get('opd/visits/:id/consultation/ink-status')
  @NotSensitive()
  @RequirePermission('opd.notes.write', { module: 'OPD' })
  @ApiOperation({
    summary:
      "The conversion state (and the converted text) of the doctor's own pen writing, without the strokes. The notes screen asks it while a block says Converting.",
  })
  async inkStatus(@Req() req: HttpReq, @Param('id') id: string) {
    return this.ink.status(id, actorOf(req));
  }

  @Put('opd/visits/:id/consultation/ink/:field')
  @HttpCode(200)
  @RequirePermission('opd.notes.write', { module: 'OPD' })
  @ApiOperation({
    summary:
      'Save the pen writing of one block (symptoms, diagnosis or advice) as strokes, or put the block back to typing. The strokes are stored first; the conversion to text runs in the background on our own server.',
  })
  async saveInk(
    @Req() req: HttpReq,
    @Param('id') id: string,
    @Param('field') field: string,
    @Body() body: InkSaveDto,
  ) {
    return this.ink.save(id, inkField(field), body, actorOf(req));
  }

  @Post('opd/visits/:id/consultation/ink/:field/convert')
  @HttpCode(200)
  @RequirePermission('opd.notes.write', { module: 'OPD' })
  @ApiOperation({ summary: 'Convert the saved pen writing of one block to text again' })
  async convertInk(@Req() req: HttpReq, @Param('id') id: string, @Param('field') field: string) {
    return this.ink.convertAgain(id, inkField(field), actorOf(req));
  }

  @Post('opd/visits/:id/complete')
  @HttpCode(200)
  @RequirePermission('opd.notes.write', { module: 'OPD' })
  @ApiOperation({
    summary: 'Complete the note and the visit. A completed note can no longer be edited.',
  })
  async complete(@Req() req: HttpReq, @Param('id') id: string) {
    return this.consultations.complete(id, actorOf(req));
  }

  @Post('opd/visits/:id/consultation/addenda')
  @HttpCode(201)
  @RequirePermission('opd.notes.write', { module: 'OPD' })
  @ApiOperation({
    summary: 'RETIRED in Step 2.1b: always refused. Use consultation/amend (Admin) instead.',
  })
  async addendum(@Req() req: HttpReq, @Param('id') id: string, @Body() body: AddendumDto) {
    return this.consultations.addAddendum(id, body, actorOf(req));
  }

  @Post('opd/visits/:id/consultation/amend')
  @HttpCode(201)
  @RequirePermission('opd.notes.amend', { module: 'OPD' })
  @ApiOperation({
    summary:
      'Change a COMPLETED consultation as a new version (who, when, a required reason). The original stays. Admin, Super Admin and Indigo Owner only.',
  })
  async amend(@Req() req: HttpReq, @Param('id') id: string, @Body() body: AmendConsultationDto) {
    return this.consultations.amend(id, body, actorOf(req));
  }

  // ----------------------------------------------------------------------------- vitals

  @Get('opd/vitals-fields')
  @NotSensitive()
  @RequirePermission('opd.vitals.read', { module: 'OPD' })
  @ApiOperation({ summary: 'The active vitals fields (name, unit, kind, warning range)' })
  async vitalsFields(@Req() req: HttpReq) {
    return this.vitals.listFields(actorOf(req));
  }

  @Get('opd/visits/:id/vitals')
  @AuditRead('VITALS_VIEW', 'OPD_VISIT')
  @RequirePermission('opd.vitals.read', { module: 'OPD' })
  @ApiOperation({ summary: 'Current vitals of one visit with the full correction history' })
  async visitVitals(@Req() req: HttpReq, @Param('id') id: string) {
    return this.vitals.getForVisit(id, actorOf(req));
  }

  @Post('opd/visits/:id/vitals')
  @HttpCode(200)
  @RequirePermission('opd.vitals.write', { module: 'OPD' })
  @ApiOperation({
    summary:
      'Record or correct vitals (all or nothing). A different value for a field that already has a reading is a correction and needs a reason.',
  })
  async recordVitals(@Req() req: HttpReq, @Param('id') id: string, @Body() body: RecordVitalsDto) {
    return this.vitals.record(id, body, actorOf(req));
  }
}
