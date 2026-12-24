import { ArgumentsHost, Catch, HttpException, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { RequestContext } from '../../common/request-context';
import type { AccessClaims } from '../auth/token.types';
import { moduleOfPath } from './activity.config';
import { ActivityService } from './activity.service';
import { refusalCodes } from './refusal-codes';

type AuthedRequest = {
  method?: string;
  route?: { path?: string };
  baseUrl?: string;
  params?: Record<string, string | undefined>;
  auth?: AccessClaims;
  hospigoContext?: RequestContext;
};

/**
 * A refused action (403) of a signed-in person is written to the activity log: the guards refuse before the
 * interceptor runs, so this filter is the only place that sees it. The answer to the person is not changed.
 */
@Catch(HttpException)
export class ActivityRefusalFilter extends BaseExceptionFilter {
  private readonly refusalLogger = new Logger(ActivityRefusalFilter.name);

  constructor(private readonly activity: ActivityService) {
    super();
  }

  override catch(exception: HttpException, host: ArgumentsHost): void {
    if (host.getType() !== 'http' || exception.getStatus() !== 403) {
      super.catch(exception, host);
      return;
    }
    const req = host.switchToHttp().getRequest<AuthedRequest>();
    const ctx = req.hospigoContext;
    if (!ctx || !req.auth || ctx.kind === 'PATIENT') {
      super.catch(exception, host);
      return;
    }
    const facts = this.activity.factsOf(req);
    ctx.activityModule = moduleOfPath(facts.routePath);
    void this.activity
      .failOpen(ctx, () =>
        this.activity.recordRequest(ctx, facts, {
          action: 'ACCESS_REFUSED',
          actionType: 'SECURITY',
          result: 'FAILURE',
          statusCode: 403,
          source: 'AUTO',
          metadata: refusalCodes(exception),
        }),
      )
      .catch((error: Error) => {
        // an HQ refusal that cannot be logged still answers 403; the owner is told
        this.refusalLogger.error(`REFUSAL NOT LOGGED request=${ctx.requestId}: ${error.message}`);
      })
      .finally(() => super.catch(exception, host));
  }
}
