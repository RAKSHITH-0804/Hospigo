import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../access/permission.decorators';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { ActivityQueryService, ACTIVITY_READ } from './activity-query.service';
import { AuditRead, NotSensitive } from './activity.decorators';

@ApiTags('activity')
@Controller('activity')
@TokenKinds('HOSPITAL')
@ApiBearerAuth()
export class ActivityController {
  constructor(private readonly query: ActivityQueryService) {}

  @Get()
  @RequirePermission(ACTIVITY_READ)
  @AuditRead('ACTIVITY_LOG_VIEW', 'ACTIVITY_LOG')
  @ApiOperation({
    summary:
      'The hospital activity log, newest first (Super Admin: all; Admin: the branches in scope)',
  })
  list(@Query() query: Record<string, unknown>) {
    return this.query.list(query);
  }

  @Get('filters')
  @RequirePermission(ACTIVITY_READ)
  @NotSensitive()
  @ApiOperation({ summary: 'What the activity log can be filtered by, within my scope' })
  filters() {
    return this.query.filters();
  }
}
